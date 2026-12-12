use base64::Engine;
use reqwest::multipart::{Form, Part};
use tauri::ipc::{InvokeBody, Request, Response};

const SERVICE: &str = "io.github.terminalis.Apix";
const ACCOUNT: &str = "ai-provider";

fn entry() -> Result<keyring::v1::Entry, String> {
    keyring::v1::Entry::new(SERVICE, ACCOUNT)
        .map_err(|e| format!("Credential store unavailable: {e}"))
}

fn stored_key() -> Result<Option<String>, String> {
    match entry()?.get_password() {
        Ok(key) => Ok(Some(key)),
        Err(keyring::v1::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Could not read the API key: {e}")),
    }
}

#[tauri::command]
pub fn ai_key_set(key: String) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() {
        return Err("The API key is empty.".into());
    }
    entry()?
        .set_password(key)
        .map_err(|e| format!("Could not save the API key: {e}"))
}

#[tauri::command]
pub fn ai_key_clear() -> Result<(), String> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::v1::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Could not remove the API key: {e}")),
    }
}

#[tauri::command]
pub fn ai_key_present() -> Result<bool, String> {
    Ok(stored_key()?.is_some())
}

fn header<'a>(request: &'a Request<'_>, name: &str) -> Result<String, String> {
    let raw = request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| format!("Missing {name}."))?;
    percent_decode(raw)
}

fn percent_decode(s: &str) -> Result<String, String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).map_err(|e| e.to_string())?;
            out.push(u8::from_str_radix(hex, 16).map_err(|e| e.to_string())?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ai_edit(request: Request<'_>) -> Result<Response, String> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err("Expected image data.".into());
    };
    let base_url = header(&request, "x-base-url")?;
    let model = header(&request, "x-model")?;
    let prompt = header(&request, "x-prompt")?;
    let size = header(&request, "x-size")?;
    let split: usize = header(&request, "x-image-length")?
        .parse()
        .map_err(|_| "Bad image length.".to_string())?;
    if split > body.len() {
        return Err("Bad image length.".into());
    }
    let key = stored_key()?.ok_or("No API key is saved. Add one in Edit → Preferences.")?;
    edit(
        &base_url,
        &key,
        &model,
        &prompt,
        &size,
        &body[..split],
        &body[split..],
    )
    .await
    .map(Response::new)
}

pub async fn edit(
    base_url: &str,
    key: &str,
    model: &str,
    prompt: &str,
    size: &str,
    image: &[u8],
    mask: &[u8],
) -> Result<Vec<u8>, String> {
    let png = |bytes: &[u8], name: &str| {
        Part::bytes(bytes.to_vec())
            .file_name(name.to_string())
            .mime_str("image/png")
    };
    let form = Form::new()
        .part(
            "image[]",
            png(image, "image.png").map_err(|e| e.to_string())?,
        )
        .part("mask", png(mask, "mask.png").map_err(|e| e.to_string())?)
        .text("prompt", prompt.to_string())
        .text("model", model.to_string())
        .text("size", size.to_string())
        .text("n", "1");

    let url = format!("{}/images/edits", base_url.trim_end_matches('/'));
    let client = reqwest::Client::new();
    let response = client
        .post(&url)
        .bearer_auth(key)
        .multipart(form)
        .send()
        .await
        .map_err(|e| format!("Could not reach the provider: {e}"))?;
    let status = response.status();
    let text = response.text().await.map_err(|e| e.to_string())?;
    let json: serde_json::Value = serde_json::from_str(&text).map_err(|_| {
        format!(
            "The provider answered {status}: {}",
            text.chars().take(300).collect::<String>()
        )
    })?;
    if !status.is_success() {
        let message = json["error"]["message"].as_str().unwrap_or(&text);
        return Err(format!("The provider answered {status}: {message}"));
    }
    let item = &json["data"][0];
    if let Some(b64) = item["b64_json"].as_str() {
        return base64::engine::general_purpose::STANDARD
            .decode(b64)
            .map_err(|e| e.to_string());
    }
    if let Some(url) = item["url"].as_str() {
        let bytes = client
            .get(url)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .bytes()
            .await
            .map_err(|e| e.to_string())?;
        return Ok(bytes.to_vec());
    }
    Err("The provider returned no image.".into())
}

#[cfg(test)]
mod tests {
    use super::{edit, percent_decode};
    use std::io::{Read, Write};
    use std::net::TcpListener;

    fn fake_provider(
        status: &'static str,
        body: &'static str,
    ) -> (String, std::thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}/v1", listener.local_addr().unwrap());
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = Vec::new();
            let mut buf = [0u8; 8192];
            loop {
                let n = stream.read(&mut buf).unwrap();
                request.extend_from_slice(&buf[..n]);
                let text = String::from_utf8_lossy(&request);
                if let Some(end) = text.find("\r\n\r\n") {
                    let length = text[..end]
                        .lines()
                        .find_map(|l| {
                            l.to_ascii_lowercase()
                                .strip_prefix("content-length:")
                                .map(|v| v.trim().parse::<usize>().unwrap())
                        })
                        .unwrap_or(0);
                    if request.len() >= end + 4 + length {
                        break;
                    }
                }
            }
            let reply = format!(
                "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(reply.as_bytes()).unwrap();
            String::from_utf8_lossy(&request).into_owned()
        });
        (base, handle)
    }

    #[test]
    fn sends_a_multipart_edit_and_decodes_the_image() {
        let (base, server) = fake_provider("200 OK", r#"{"data":[{"b64_json":"AQID"}]}"#);
        let out = tauri::async_runtime::block_on(edit(
            &format!("{base}/"),
            "test-key",
            "test-model",
            "a red barn → sunset",
            "1536x1024",
            b"IMAGE",
            b"MASK",
        ))
        .unwrap();
        assert_eq!(out, vec![1, 2, 3]);
        let request = server.join().unwrap();
        assert!(request.starts_with("POST /v1/images/edits HTTP/1.1"));
        assert!(
            request
                .to_ascii_lowercase()
                .contains("authorization: bearer test-key")
        );
        for part in [
            "name=\"image[]\"; filename=\"image.png\"\r\nContent-Type: image/png\r\n\r\nIMAGE",
            "name=\"mask\"; filename=\"mask.png\"\r\nContent-Type: image/png\r\n\r\nMASK",
            "name=\"prompt\"\r\n\r\na red barn → sunset",
            "name=\"model\"\r\n\r\ntest-model",
            "name=\"size\"\r\n\r\n1536x1024",
            "name=\"n\"\r\n\r\n1",
        ] {
            assert!(request.contains(part), "missing {part:?}");
        }
    }

    #[test]
    fn reports_the_provider_error_message() {
        let (base, server) = fake_provider(
            "400 Bad Request",
            r#"{"error":{"message":"Invalid size."}}"#,
        );
        let err = tauri::async_runtime::block_on(edit(&base, "k", "m", "p", "1x1", b"I", b"M"))
            .unwrap_err();
        server.join().unwrap();
        assert_eq!(err, "The provider answered 400 Bad Request: Invalid size.");
    }

    #[test]
    fn decodes_percent_escapes() {
        assert_eq!(percent_decode("a%20b%E2%86%92c").unwrap(), "a b→c");
        assert_eq!(percent_decode("plain").unwrap(), "plain");
    }
}
