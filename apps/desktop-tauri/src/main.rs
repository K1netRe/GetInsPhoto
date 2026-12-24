#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use std::net::ToSocketAddrs;
use tauri::{AppHandle, Emitter, Listener, Manager, WebviewUrl, WebviewWindowBuilder};

// 强制 IPv4 解析：规避 IPv6 黑洞导致的 CDN 连接间歇失败
struct V4Resolver;
impl reqwest::dns::Resolve for V4Resolver {
    fn resolve(&self, name: reqwest::dns::Name) -> reqwest::dns::Resolving {
        let host = name.as_str().to_string();
        Box::pin(async move {
            let iter = (host.as_str(), 0)
                .to_socket_addrs()
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error + Send + Sync>)?;
            let v: Vec<std::net::SocketAddr> = iter.filter(|a| a.is_ipv4()).collect();
            Ok(Box::new(v.into_iter()) as reqwest::dns::Addrs)
        })
    }
}

const UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const COLLECT_JS: &str = include_str!("collect.js");

#[derive(Default)]
struct CollectorTx(Mutex<Option<std::sync::mpsc::Sender<String>>>);

#[derive(Serialize, Deserialize, Clone)]
struct Config {
    out_dir: String,
}

#[derive(Serialize, Clone)]
struct ImageInfo {
    file: String,
    width: u32,
    height: u32,
    bytes: u64,
}
#[derive(Serialize, Clone)]
struct Meta {
    shortcode: String,
    source_url: String,
    author: String,
    kind: String,
}
#[derive(Serialize, Clone)]
struct DonePayload {
    meta: Meta,
    images: Vec<ImageInfo>,
    out_dir: String,
}

fn default_out_dir() -> String {
    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .unwrap_or_else(|_| ".".into());
    std::path::Path::new(&home)
        .join("INS图片素材")
        .to_string_lossy()
        .into()
}
fn load_config(app: &AppHandle) -> Config {
    let p = app.path().app_config_dir().unwrap().join("config.json");
    std::fs::read_to_string(&p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(Config { out_dir: default_out_dir() })
}
fn save_config(app: &AppHandle, c: &Config) {
    let d = app.path().app_config_dir().unwrap();
    let _ = std::fs::create_dir_all(&d);
    let _ = std::fs::write(d.join("config.json"), serde_json::to_string_pretty(c).unwrap());
}

#[tauri::command]
fn get_config(app: AppHandle) -> Config {
    let c = load_config(&app);
    let _ = std::fs::create_dir_all(&c.out_dir);
    c
}
#[tauri::command]
fn set_config(app: AppHandle, out_dir: String) -> Config {
    let c = Config { out_dir };
    let _ = std::fs::create_dir_all(&c.out_dir);
    save_config(&app, &c);
    c
}
#[tauri::command]
fn open_folder(app: AppHandle) {
    let c = load_config(&app);
    #[cfg(target_os = "windows")]
    let _ = std::process::Command::new("explorer").arg(&c.out_dir).spawn();
    #[cfg(not(target_os = "windows"))]
    let _ = std::process::Command::new("open").arg(&c.out_dir).spawn();
}
#[tauri::command]
fn read_image_b64(app: AppHandle, file: String) -> Result<String, String> {
    let c = load_config(&app);
    let p = std::path::Path::new(&c.out_dir).join(&file);
    let b = std::fs::read(&p).map_err(|e| e.to_string())?;
    Ok(base64::engine::general_purpose::STANDARD.encode(b))
}
#[tauri::command]
fn save_thumb(app: AppHandle, file: String, dataurl: String) -> Result<String, String> {
    let c = load_config(&app);
    let b64 = dataurl.split(',').nth(1).ok_or("bad dataurl")?;
    let b = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|e| e.to_string())?;
    let d = std::path::Path::new(&c.out_dir).join(".meta/thumbs");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let p = d.join(&file);
    std::fs::write(&p, b).map_err(|e| e.to_string())?;
    Ok(p.to_string_lossy().into())
}

fn file_id(u: &str) -> Option<String> {
    regex::Regex::new(r"/(\d+)_\d+_\d+_n\.")
        .unwrap()
        .captures(u)
        .map(|c| c[1].to_string())
}
fn variant_width(u: &str) -> u32 {
    let Ok(url) = url::Url::parse(u) else { return 0 };
    let q: std::collections::HashMap<_, _> = url.query_pairs().collect();
    let stp = q.get("stp").map(|s| s.to_string()).unwrap_or_default();
    if let Some(c) = regex::Regex::new(r"[sp](\d+)x(\d+)").unwrap().captures(&stp) {
        return c[1].parse().unwrap_or(0);
    }
    if let Some(efg) = q.get("efg") {
        if let Ok(b) = base64::engine::general_purpose::STANDARD.decode(efg.as_bytes()) {
            if let Ok(j) = serde_json::from_slice::<serde_json::Value>(&b) {
                if let Some(tag) = j["vencode_tag"].as_str() {
                    if let Some(c) = regex::Regex::new(r"xpidr\.(\d+)").unwrap().captures(tag) {
                        return c[1].parse().unwrap_or(0);
                    }
                }
            }
        }
    }
    if stp.contains("_tt6") {
        return 1440;
    }
    0
}
fn dedupe_pick(urls: &[String]) -> Vec<String> {
    let mut order: Vec<String> = vec![];
    let mut best: std::collections::HashMap<String, (u32, String)> = Default::default();
    for u in urls {
        let Some(id) = file_id(u) else { continue };
        let w = variant_width(u);
        if w < 640 {
            continue;
        }
        if !best.contains_key(&id) {
            order.push(id.clone());
        }
        let e = best.entry(id).or_insert((0, String::new()));
        if w > e.0 {
            *e = (w, u.clone());
        }
    }
    order.iter().map(|id| best[id].1.clone()).collect()
}
fn jpeg_dims(b: &[u8]) -> Option<(u32, u32)> {
    let mut i = 2;
    while i + 9 < b.len() {
        if b[i] != 0xFF {
            i += 1;
            continue;
        }
        let m = b[i + 1];
        if m == 0xC0 || m == 0xC2 {
            let h = u16::from_be_bytes([b[i + 5], b[i + 6]]) as u32;
            let w = u16::from_be_bytes([b[i + 7], b[i + 8]]) as u32;
            return Some((w, h));
        }
        if m == 0xD8 || (0xD0..=0xD9).contains(&m) {
            i += 2;
            continue;
        }
        let len = u16::from_be_bytes([b[i + 2], b[i + 3]]) as usize;
        i += 2 + len;
    }
    None
}
fn author_prefix(a: &str) -> String {
    let pre: String = a.trim().chars().take(3).collect();
    let clean: String = pre
        .chars()
        .filter(|c| !c.is_whitespace() && !"\\/:*?\"<>|".contains(*c))
        .collect();
    if clean.is_empty() {
        "ins".into()
    } else {
        clean
    }
}
fn stamp() -> String {
    chrono::Local::now().format("%Y%m%d-%H%M%S").to_string()
}

#[tauri::command]
fn extract(app: AppHandle, url: String) -> Result<(), String> {
    let app2 = app.clone();
    tauri::async_runtime::spawn(async move { run_extract(app2, url).await });
    Ok(())
}

async fn fetch_bytes(client: &reqwest::Client, url: &str) -> Result<Vec<u8>, (&'static str, String)> {
    for attempt in 0..3u64 {
        match client.get(url).header("Referer", "https://www.instagram.com/").send().await {
            Ok(r) if r.status().is_success() => {
                return r.bytes().await.map(|b| b.to_vec()).map_err(|e| ("NETWORK", e.to_string()));
            }
            Ok(r) if r.status().as_u16() == 403 || r.status().as_u16() == 410 => {
                return Err(("URL_EXPIRED", format!("HTTP {}", r.status())));
            }
            _ => {}
        }
        std::thread::sleep(std::time::Duration::from_millis(800 * (attempt + 1)));
    }
    // 回退系统 curl（系统 TLS 栈），-f 使 HTTP 错误返回非零
    let out = std::process::Command::new("curl")
        .args(["-s", "-f", "--max-time", "30", "-A", UA, "-e", "https://www.instagram.com/", url])
        .output();
    match out {
        Ok(o) if o.status.success() && !o.stdout.is_empty() => Ok(o.stdout),
        Ok(o) if o.status.code() == Some(22) => Err(("URL_EXPIRED", "curl HTTP 错误".into())),
        _ => Err(("NETWORK", "reqwest 与 curl 均失败，请检查网络/代理".into())),
    }
}

async fn run_extract(app: AppHandle, url: String) {
    let emit = |stage: &str, msg: String, cur: Option<u32>, tot: Option<u32>| {
        let _ = app.emit(
            "extract-progress",
            serde_json::json!({"stage":stage,"message":msg,"current":cur,"total":tot}),
        );
    };
    let fail = |code: &str, msg: String| {
        let _ = app.emit("extract-error", serde_json::json!({"code":code,"message":msg}));
    };
    let re = regex::Regex::new(r"/(p|reel|tv)/([A-Za-z0-9_-]+)").unwrap();
    let Some(c) = re.captures(&url) else {
        fail("INVALID_URL", "链接无效".into());
        return;
    };
    let shortcode = c[2].to_string();
    let kind = if &c[1] == "p" { "post" } else { "reel" };
    emit("normalize", format!("shortcode={}", shortcode), None, None);
    let cfg = load_config(&app);
    let _ = std::fs::create_dir_all(&cfg.out_dir);
    let embed = format!("https://www.instagram.com/p/{}/embed/captioned/", shortcode);
    emit("open", "打开嵌入页".into(), None, None);

    let (tx, rx) = std::sync::mpsc::channel::<String>();
    *app.state::<CollectorTx>().0.lock().unwrap() = Some(tx);
    let nav_app = app.clone();
    let builder = WebviewWindowBuilder::new(&app, "collector", WebviewUrl::External(embed.parse().unwrap()))
        .visible(false)
        .on_navigation(move |u| {
            if u.scheme() == "inscollect" {
                let payload = u
                    .query_pairs()
                    .find(|(k, _)| k == "payload")
                    .map(|(_, v)| v.to_string())
                    .unwrap_or_default();
                let kindpath = u.host_str().unwrap_or("").to_string();
                let msg = serde_json::json!({"kind":kindpath,"payload":payload}).to_string();
                if let Some(tx) = nav_app.state::<CollectorTx>().0.lock().unwrap().as_ref() {
                    let _ = tx.send(msg);
                }
                false
            } else {
                true
            }
        })
        .on_page_load(|w, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                let _ = w.eval(COLLECT_JS);
            }
        });
    let coll = match builder.build() {
        Ok(w) => w,
        Err(e) => {
            fail("PARSE_FAILED", e.to_string());
            return;
        }
    };

    let mut result: Option<serde_json::Value> = None;
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(60);
    while std::time::Instant::now() < deadline {
        match rx.recv_timeout(std::time::Duration::from_millis(300)) {
            Ok(msg) => {
                let v: serde_json::Value = serde_json::from_str(&msg).unwrap_or_default();
                if v["kind"] == "result" {
                    result = serde_json::from_str(v["payload"].as_str().unwrap_or("{}")).ok();
                    break;
                } else if v["kind"] == "progress" {
                    if let Ok(p) = serde_json::from_str::<serde_json::Value>(v["payload"].as_str().unwrap_or("{}")) {
                        emit(
                            "collect",
                            "翻页采集".into(),
                            p["current"].as_u64().map(|x| x as u32),
                            p["total"].as_u64().map(|x| x as u32),
                        );
                    }
                }
            }
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => continue,
            Err(_) => break,
        }
    }
    *app.state::<CollectorTx>().0.lock().unwrap() = None;
    let _ = coll.close();
    let Some(res) = result else {
        fail("LOGIN_REQUIRED", "未采到内容，可能仅登录可见或风控".into());
        return;
    };
    let urls: Vec<String> = res["urls"]
        .as_array()
        .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
        .unwrap_or_default();
    let author = res["author"].as_str().unwrap_or("").to_string();
    let mut picked = dedupe_pick(&urls);
    if picked.is_empty() {
        fail("PARSE_FAILED", "未采集到图片".into());
        return;
    }
    if kind == "reel" {
        picked.truncate(1);
    }
    emit("select", format!("选定 {} 张", picked.len()), None, Some(picked.len() as u32));

    let client = reqwest::Client::builder()
        .user_agent(UA)
        .dns_resolver(Arc::new(V4Resolver))
        .connect_timeout(std::time::Duration::from_secs(20))
        .http1_only()
        .build()
        .unwrap();
    let st = stamp();
    let prefix = author_prefix(&author);
    let mut images: Vec<ImageInfo> = vec![];
    for (i, u) in picked.iter().enumerate() {
        let file = format!("{}-{}-{:02}.jpg", st, prefix, i + 1);
        emit("download", format!("下载 {}", file), Some(i as u32 + 1), Some(picked.len() as u32));
        let bytes = match fetch_bytes(&client, u).await {
            Ok(b) => b,
            Err((code, msg)) => {
                fail(code, msg);
                return;
            }
        };
        let Some((w, h)) = jpeg_dims(&bytes) else {
            fail("PARSE_FAILED", "非 JPEG".into());
            return;
        };
        let p = std::path::Path::new(&cfg.out_dir).join(&file);
        if std::fs::write(&p, &bytes).is_err() {
            fail("PARSE_FAILED", "落盘失败".into());
            return;
        }
        emit("verify", format!("{} {}x{}", file, w, h), Some(i as u32 + 1), Some(picked.len() as u32));
        images.push(ImageInfo { file, width: w, height: h, bytes: bytes.len() as u64 });
    }
    let meta = Meta {
        shortcode: shortcode.clone(),
        source_url: format!("https://www.instagram.com/p/{}/", shortcode),
        author: author.clone(),
        kind: kind.into(),
    };
    let done = DonePayload { meta, images, out_dir: cfg.out_dir.clone() };
    let _ = std::fs::create_dir_all(std::path::Path::new(&cfg.out_dir).join(".meta"));
    let _ = std::fs::write(
        std::path::Path::new(&cfg.out_dir).join(".meta").join(format!("{}.json", shortcode)),
        serde_json::to_string_pretty(&done).unwrap(),
    );
    let _ = app.emit("extract-done", &done);
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.set_focus();
            }
            if let Some(url) = args.iter().find(|a| a.starts_with("http")) {
                let h = app.clone();
                let u = url.clone();
                tauri::async_runtime::spawn(async move { run_extract(h, u).await });
            }
        }))
        .manage(CollectorTx::default())
        .invoke_handler(tauri::generate_handler![
            get_config, set_config, open_folder, read_image_b64, save_thumb, extract
        ])
        .setup(|app| {
            let c = load_config(&app.handle());
            let _ = std::fs::create_dir_all(&c.out_dir);
            if std::env::args().any(|a| a == "--boot") {
                app.handle().exit(0);
            }
            if let Some(url) = std::env::args().skip(1).find(|a| a.starts_with("http")) {
                let h = app.handle().clone();
                let h_done = h.clone();
                app.listen_any("extract-done", move |e| {
                    println!("SMOKE_DONE {}", e.payload());
                    h_done.exit(0);
                });
                let h_err = h.clone();
                app.listen_any("extract-error", move |e| {
                    println!("SMOKE_ERR {}", e.payload());
                    h_err.exit(1);
                });
                tauri::async_runtime::spawn(async move { run_extract(h, url).await });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}