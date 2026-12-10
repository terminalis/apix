use std::time::Duration;
use tauri::ipc::Response;

const TIMEOUT: Duration = Duration::from_secs(60);

#[tauri::command]
pub async fn fetch_url(url: String) -> Result<Response, String> {
    fetch(&url).await.map(Response::new)
}

async fn fetch(url: &str) -> Result<Vec<u8>, String> {
    let parsed =
        reqwest::Url::parse(url.trim()).map_err(|_| "That is not a valid URL.".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Only http and https URLs can be opened.".into());
    }
    let client = reqwest::Client::builder()
        .timeout(TIMEOUT)
        .build()
        .map_err(|e| e.to_string())?;
    let response = client
        .get(parsed)
        .send()
        .await
        .map_err(|e| format!("Could not load the URL: {e}"))?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!("The server answered {status}."));
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|e| format!("Could not load the URL: {e}"))?;
    Ok(bytes.to_vec())
}

#[cfg(test)]
mod tests {
    use super::fetch;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    fn serve_once(reply: &'static [u8]) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0u8; 4096];
            let _ = stream.read(&mut buf).unwrap();
            stream.write_all(reply).unwrap();
        });
        base
    }

    #[test]
    fn downloads_the_body() {
        let base =
            serve_once(b"HTTP/1.1 200 OK\r\ncontent-length: 3\r\nconnection: close\r\n\r\nPNG");
        let bytes = tauri::async_runtime::block_on(fetch(&format!("{base}/a.png"))).unwrap();
        assert_eq!(bytes, b"PNG");
    }

    #[test]
    fn reports_a_failed_status() {
        let base =
            serve_once(b"HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n");
        let err =
            tauri::async_runtime::block_on(fetch(&format!("{base}/missing.png"))).unwrap_err();
        assert_eq!(err, "The server answered 404 Not Found.");
    }

    #[test]
    fn refuses_other_schemes() {
        let err = tauri::async_runtime::block_on(fetch("file:///etc/passwd")).unwrap_err();
        assert_eq!(err, "Only http and https URLs can be opened.");
        assert_eq!(
            tauri::async_runtime::block_on(fetch("not a url")).unwrap_err(),
            "That is not a valid URL."
        );
    }
}
