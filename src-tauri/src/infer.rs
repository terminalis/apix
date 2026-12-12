use ort::environment::Environment;
use ort::session::Session;
use ort::value::{Tensor, TensorElementType};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter};

use crate::models;

pub const MASK_SIZE: usize = 1024;
const MEAN: [f32; 3] = [0.485, 0.456, 0.406];
const STD: [f32; 3] = [0.229, 0.224, 0.225];
const OVERLAP: usize = 16;

#[derive(Default)]
pub struct Sessions(Mutex<HashMap<String, Arc<Mutex<Session>>>>);

impl Sessions {
    pub fn forget(&self, id: &str) {
        self.0.lock().unwrap().remove(id);
    }

    fn get(&self, app: &AppHandle, id: &str) -> Result<Arc<Mutex<Session>>, String> {
        if let Some(s) = self.0.lock().unwrap().get(id) {
            return Ok(s.clone());
        }
        let path = models::path(app, id)?;
        if !path.is_file() {
            return Err(format!("The model {id} is not downloaded."));
        }
        let session = Arc::new(Mutex::new(load(&path)?));
        self.0
            .lock()
            .unwrap()
            .insert(id.to_string(), session.clone());
        Ok(session)
    }
}

pub fn load(path: &std::path::Path) -> Result<Session, String> {
    Session::builder(environment()?)
        .map_err(|e| e.to_string())?
        .commit_from_file(path)
        .map_err(|e| format!("Could not load the model: {e}"))
}

fn environment() -> Result<&'static Environment, String> {
    static ENV: OnceLock<Result<Environment, String>> = OnceLock::new();
    ENV.get_or_init(|| {
        let builder = ort::init().with_name("apix");
        #[cfg(windows)]
        let builder = builder.with_execution_providers([ort::ep::DirectML::default().build()]);
        #[cfg(target_os = "macos")]
        let builder = builder.with_execution_providers([ort::ep::CoreML::default().build()]);
        builder
            .build()
            .map_err(|e| format!("Could not start ONNX Runtime: {e}"))
    })
    .as_ref()
    .map_err(|e| e.clone())
}

fn raw(request: &Request<'_>) -> Result<Vec<u8>, String> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes.clone()),
        _ => Err("Expected image data.".into()),
    }
}

fn header_usize(request: &Request<'_>, name: &str) -> Result<usize, String> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok())
        .ok_or_else(|| format!("Missing {name}."))
}

fn run_float(session: &mut Session, shape: [usize; 4], data: Vec<f32>) -> Result<Vec<f32>, String> {
    let ty = session.inputs()[0].dtype().tensor_type();
    let outputs = if ty == Some(TensorElementType::Float16) {
        let half: Vec<half::f16> = data.into_iter().map(half::f16::from_f32).collect();
        let input = Tensor::from_array((shape, half)).map_err(|e| e.to_string())?;
        session
            .run(ort::inputs![input])
            .map_err(|e| e.to_string())?
    } else {
        let input = Tensor::from_array((shape, data)).map_err(|e| e.to_string())?;
        session
            .run(ort::inputs![input])
            .map_err(|e| e.to_string())?
    };
    let out = &outputs[0];
    if let Ok((_, v)) = out.try_extract_tensor::<f32>() {
        return Ok(v.to_vec());
    }
    let (_, v) = out
        .try_extract_tensor::<half::f16>()
        .map_err(|e| e.to_string())?;
    Ok(v.iter().map(|x| x.to_f32()).collect())
}

#[tauri::command]
pub async fn segment(
    app: AppHandle,
    state: tauri::State<'_, Sessions>,
    request: Request<'_>,
) -> Result<Response, String> {
    let rgba = raw(&request)?;
    let n = MASK_SIZE * MASK_SIZE;
    if rgba.len() != n * 4 {
        return Err("Unexpected image size.".into());
    }
    let id = if models::present(&app, "mask-hq") {
        "mask-hq"
    } else {
        "mask-standard"
    };
    let session = state.get(&app, id)?;
    tauri::async_runtime::spawn_blocking(move || {
        segment_rgba(&mut session.lock().unwrap(), &rgba).map(Response::new)
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn segment_rgba(session: &mut Session, rgba: &[u8]) -> Result<Vec<u8>, String> {
    let n = MASK_SIZE * MASK_SIZE;
    let mut input = vec![0f32; 3 * n];
    for i in 0..n {
        for c in 0..3 {
            input[c * n + i] = (rgba[i * 4 + c] as f32 / 255.0 - MEAN[c]) / STD[c];
        }
    }
    let logits = run_float(session, [1, 3, MASK_SIZE, MASK_SIZE], input)?;
    if logits.len() < n {
        return Err("Unexpected model output.".into());
    }
    Ok(logits[..n]
        .iter()
        .map(|&x| (255.0 / (1.0 + (-x).exp())).round() as u8)
        .collect())
}

#[derive(Clone, Serialize)]
struct UpscaleProgress {
    done: usize,
    total: usize,
}

fn reflect(i: isize, n: usize) -> usize {
    if n == 1 {
        return 0;
    }
    let period = 2 * (n as isize - 1);
    let m = i.rem_euclid(period);
    (if m < n as isize { m } else { period - m }) as usize
}

pub fn tile_cores(n: usize, tile: usize) -> Vec<(usize, usize)> {
    let core = tile - 2 * OVERLAP;
    (0..n).step_by(core).map(|s| (s, core.min(n - s))).collect()
}

#[tauri::command]
pub async fn upscale(
    app: AppHandle,
    state: tauri::State<'_, Sessions>,
    request: Request<'_>,
) -> Result<Response, String> {
    let rgba = raw(&request)?;
    let (w, h) = (
        header_usize(&request, "x-width")?,
        header_usize(&request, "x-height")?,
    );
    let factor = header_usize(&request, "x-factor")?;
    let (id, tile) = match factor {
        2 => ("upscale-x2", 512),
        4 => ("upscale-x4", 256),
        _ => return Err("Unsupported scale.".into()),
    };
    if rgba.len() != w * h * 4 {
        return Err("Unexpected image size.".into());
    }
    let session = state.get(&app, id)?;
    tauri::async_runtime::spawn_blocking(move || {
        upscale_rgba(
            &mut session.lock().unwrap(),
            &rgba,
            w,
            h,
            factor,
            tile,
            |done, total| {
                let _ = app.emit("upscale-progress", UpscaleProgress { done, total });
            },
        )
        .map(Response::new)
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn upscale_rgba(
    session: &mut Session,
    rgba: &[u8],
    w: usize,
    h: usize,
    factor: usize,
    tile: usize,
    progress: impl Fn(usize, usize),
) -> Result<Vec<u8>, String> {
    let (ow, oh) = (w * factor, h * factor);
    let mut out = vec![255u8; ow * oh * 4];
    let (xs, ys) = (tile_cores(w, tile), tile_cores(h, tile));
    let total = xs.len() * ys.len();
    let tn = tile * tile;
    let to = tile * factor;
    let on = to * to;
    let mut done = 0;
    for &(y0, ch) in &ys {
        for &(x0, cw) in &xs {
            let mut input = vec![0f32; 3 * tn];
            for ty in 0..tile {
                let sy = reflect(y0 as isize - OVERLAP as isize + ty as isize, h);
                for tx in 0..tile {
                    let sx = reflect(x0 as isize - OVERLAP as isize + tx as isize, w);
                    let p = (sy * w + sx) * 4;
                    for c in 0..3 {
                        input[c * tn + ty * tile + tx] = rgba[p + c] as f32 / 255.0;
                    }
                }
            }
            let result = run_float(session, [1, 3, tile, tile], input)?;
            if result.len() < 3 * on {
                return Err("Unexpected model output.".into());
            }
            for y in 0..ch * factor {
                let sy = OVERLAP * factor + y;
                let dy = y0 * factor + y;
                for x in 0..cw * factor {
                    let sx = OVERLAP * factor + x;
                    let d = (dy * ow + x0 * factor + x) * 4;
                    for c in 0..3 {
                        out[d + c] =
                            (result[c * on + sy * to + sx].clamp(0.0, 1.0) * 255.0).round() as u8;
                    }
                }
            }
            done += 1;
            progress(done, total);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::{OVERLAP, reflect, tile_cores};

    #[test]
    fn reflects_out_of_range_indices() {
        assert_eq!(reflect(-1, 5), 1);
        assert_eq!(reflect(5, 5), 3);
        assert_eq!(reflect(-7, 5), 1);
        assert_eq!(reflect(3, 1), 0);
    }

    #[test]
    fn tile_cores_cover_the_axis_once() {
        for n in [1, 100, 480, 481, 2000] {
            let cores = tile_cores(n, 512);
            assert_eq!(cores[0].0, 0);
            assert_eq!(cores.iter().map(|c| c.1).sum::<usize>(), n);
            assert!(cores.iter().all(|c| c.1 <= 512 - 2 * OVERLAP));
        }
    }

    #[test]
    #[ignore]
    fn real_models_run() {
        use super::{MASK_SIZE, load, segment_rgba, upscale_rgba};
        use crate::models::{fetch, model};
        let dir = std::path::PathBuf::from(std::env::var("APPDATA").unwrap())
            .join("io.github.terminalis.Apix")
            .join("models");
        for id in ["mask-standard", "upscale-x2", "upscale-x4"] {
            let target = dir.join(format!("{id}.onnx"));
            if !target.is_file() {
                tauri::async_runtime::block_on(fetch(model(id).unwrap(), &target, |_| {})).unwrap();
            }
        }

        let n = MASK_SIZE;
        let mut rgba = vec![255u8; n * n * 4];
        for y in 0..n {
            for x in 0..n {
                let i = (y * n + x) * 4;
                let inside =
                    ((x as f32 - 512.0).powi(2) + (y as f32 - 512.0).powi(2)).sqrt() < 220.0;
                let c = if inside {
                    [200, 40, 40]
                } else if (x / 64 + y / 64) % 2 == 0 {
                    [90, 120, 40]
                } else {
                    [70, 95, 35]
                };
                rgba[i..i + 3].copy_from_slice(&c);
            }
        }
        let mut seg = load(&dir.join("mask-standard.onnx")).unwrap();
        println!("mask input {:?}", seg.inputs()[0].dtype());
        let t = std::time::Instant::now();
        let mask = segment_rgba(&mut seg, &rgba).unwrap();
        println!("segment {:?}", t.elapsed());
        let centre = mask[512 * n + 512] as u32;
        let corner = mask[40 * n + 40] as u32;
        println!("mask centre {centre} corner {corner}");
        assert!(centre > 200 && corner < 50);

        let (w, h) = (300usize, 200usize);
        let mut img = vec![255u8; w * h * 4];
        for y in 0..h {
            for x in 0..w {
                let i = (y * w + x) * 4;
                img[i] = (x * 255 / w) as u8;
                img[i + 1] = (y * 255 / h) as u8;
                img[i + 2] = 128;
            }
        }
        for (id, factor, tile) in [("upscale-x2", 2, 512), ("upscale-x4", 4, 256)] {
            let mut up = load(&dir.join(format!("{id}.onnx"))).unwrap();
            println!("{id} input {:?}", up.inputs()[0].dtype());
            let t = std::time::Instant::now();
            let out = upscale_rgba(&mut up, &img, w, h, factor, tile, |_, _| {}).unwrap();
            println!("{id} {:?}", t.elapsed());
            assert_eq!(out.len(), w * factor * h * factor * 4);
            let mut err = 0u64;
            for y in 0..h {
                for x in 0..w {
                    let o = ((y * factor + factor / 2) * w * factor + x * factor + factor / 2) * 4;
                    let i = (y * w + x) * 4;
                    for c in 0..3 {
                        err += (out[o + c] as i32 - img[i + c] as i32).unsigned_abs() as u64;
                    }
                }
            }
            let mean = err as f64 / (w * h * 3) as f64;
            println!("{id} mean error {mean:.2}");
            assert!(mean < 6.0);
        }
    }
}
