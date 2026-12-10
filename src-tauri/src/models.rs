use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::AsyncWriteExt;

pub struct Model {
    pub id: &'static str,
    pub name: &'static str,
    url: &'static str,
    pub size: u64,
    sha256: &'static str,
}

pub const MODELS: &[Model] = &[
    Model {
        id: "mask-standard",
        name: "Subject mask, standard (BiRefNet lite)",
        url: "https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/onnx/model_fp16.onnx",
        size: 114_538_221,
        sha256: "d39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402",
    },
    Model {
        id: "mask-hq",
        name: "Subject mask, high quality (BiRefNet)",
        url: "https://huggingface.co/onnx-community/BiRefNet-ONNX/resolve/534d3c82d3bb8b2f0867db6dfbc3a525b8e42f67/onnx/model_fp16.onnx",
        size: 489_666_272,
        sha256: "3654c741eb80bd926ada8fed1713b506ccf8d30eb1f6487e87eb9f234f33df09",
    },
    Model {
        id: "upscale-x2",
        name: "Upscaler 2x (RealPLKSR)",
        url: "https://huggingface.co/darktable-org/upscale-realplksr-onnx/resolve/0bb636eeeed5fffd256571c3cc440d9fdf62467e/onnx/model_x2.onnx",
        size: 29_627_920,
        sha256: "d7abb65092f3808d3aa255ffdab42b1d672883915d90adbdd321204168b9f293",
    },
    Model {
        id: "upscale-x4",
        name: "Upscaler 4x (RealPLKSR)",
        url: "https://huggingface.co/darktable-org/upscale-realplksr-onnx/resolve/0bb636eeeed5fffd256571c3cc440d9fdf62467e/onnx/model_x4.onnx",
        size: 29_711_010,
        sha256: "8ce692652494e2e5c31e1f7c7ab61eb084e9a450cde727a374f5d6746cfe054b",
    },
];

pub fn model(id: &str) -> Result<&'static Model, String> {
    MODELS
        .iter()
        .find(|m| m.id == id)
        .ok_or_else(|| format!("Unknown model {id}."))
}

fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("models"))
}

pub fn path(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    Ok(dir(app)?.join(format!("{}.onnx", model(id)?.id)))
}

pub fn present(app: &AppHandle, id: &str) -> bool {
    path(app, id).map(|p| p.is_file()).unwrap_or(false)
}

#[derive(Serialize)]
pub struct Status {
    id: &'static str,
    name: &'static str,
    size: u64,
    present: bool,
}

#[tauri::command]
pub fn models_status(app: AppHandle) -> Vec<Status> {
    MODELS
        .iter()
        .map(|m| Status {
            id: m.id,
            name: m.name,
            size: m.size,
            present: present(&app, m.id),
        })
        .collect()
}

#[derive(Clone, Serialize)]
struct Progress {
    id: String,
    received: u64,
    total: u64,
}

pub async fn fetch(m: &Model, target: &Path, progress: impl Fn(u64)) -> Result<(), String> {
    tokio::fs::create_dir_all(target.parent().unwrap())
        .await
        .map_err(|e| e.to_string())?;
    let partial = target.with_extension("onnx.part");
    let result = stream_to(m, &partial, progress).await;
    if result.is_err() {
        let _ = tokio::fs::remove_file(&partial).await;
        return result;
    }
    tokio::fs::rename(&partial, target)
        .await
        .map_err(|e| e.to_string())
}

async fn stream_to(m: &Model, partial: &Path, progress: impl Fn(u64)) -> Result<(), String> {
    let response = reqwest::get(m.url)
        .await
        .map_err(|e| format!("Download failed: {e}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "Download failed: the server answered {}.",
            response.status()
        ));
    }
    let mut file = tokio::fs::File::create(partial)
        .await
        .map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut received = 0u64;
    let mut last = 0u64;
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("Download failed: {e}"))?;
        hasher.update(&chunk);
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        received += chunk.len() as u64;
        if received - last >= 1 << 20 || received == m.size {
            last = received;
            progress(received);
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    let digest: String = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if digest != m.sha256 {
        return Err(
            "The downloaded file does not match its expected checksum and was deleted.".into(),
        );
    }
    Ok(())
}

#[tauri::command]
pub async fn model_download(app: AppHandle, id: String) -> Result<(), String> {
    let m = model(&id)?;
    let target = path(&app, m.id)?;
    fetch(m, &target, |received| {
        let _ = app.emit(
            "model-progress",
            Progress {
                id: id.clone(),
                received,
                total: m.size,
            },
        );
    })
    .await
}

#[tauri::command]
pub async fn model_remove(
    app: AppHandle,
    state: tauri::State<'_, crate::infer::Sessions>,
    id: String,
) -> Result<(), String> {
    state.forget(&id);
    let target = path(&app, &id)?;
    match tokio::fs::remove_file(&target).await {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}
