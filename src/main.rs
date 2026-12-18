#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
// YTlite: a custom YouTube frontend. The UI lives in ../ui and is served to the
// webview through a custom protocol. yt-dlp provides search results, personalised
// feeds and direct, ad-free stream URLs, so there are no ads to block.
//
//  * Sign-in happens in a real Google page in a second window. We never see the
//    password; we only keep the resulting session cookies (for feeds), on this device.
//  * Downloads are limited only by free disk space and are played back from a loopback-only
//    file server (Range-capable) so they work fully offline.

use std::{
    borrow::Cow,
    collections::{HashMap, HashSet},
    fs,
    io::{BufRead, BufReader, Read, Seek, SeekFrom, Write},
    net::{TcpListener, TcpStream},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU8, Ordering},
        Arc, LazyLock, Mutex, OnceLock,
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use serde_json::{json, Value};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy},
    window::{Icon, ResizeDirection, WindowBuilder},
};
#[cfg(windows)]
use tao::platform::windows::WindowExtWindows;
use wry::{
    http::{header::CONTENT_TYPE, Request, Response},
    PageLoadEvent, WebContext, WebViewBuilder,
};

/// Downloads aren't capped by count any more, only by free disk space: keep this much free, plus a little per download in flight.
const DISK_RESERVE: u64 = 2 * 1024 * 1024 * 1024;

enum UserEvent {
    Script(String),
    SignIn,
    SignOut,
    SigninLanded(String),
    RefreshCookies,
    Win(String),
    Tray(bool),
    TrayMenu(String),
    TrayShow,
}

const ASSETS: &[(&str, &str, &str)] = &[
    ("/", "text/html; charset=utf-8", include_str!("../ui/index.html")),
    ("/index.html", "text/html; charset=utf-8", include_str!("../ui/index.html")),
    ("/app.css", "text/css; charset=utf-8", include_str!("../ui/app.css")),
    ("/app.js", "text/javascript; charset=utf-8", include_str!("../ui/app.js")),
    ("/features.js", "text/javascript; charset=utf-8", include_str!("../ui/features.js")),
    ("/extras.js", "text/javascript; charset=utf-8", include_str!("../ui/extras.js")),
    ("/more.js", "text/javascript; charset=utf-8", include_str!("../ui/more.js")),
    ("/polish.js", "text/javascript; charset=utf-8", include_str!("../ui/polish.js")),
    ("/news.json", "application/json; charset=utf-8", include_str!("../ui/news.json")),
    ("/reliability.js", "text/javascript; charset=utf-8", include_str!("../ui/reliability.js")),
];

const SIGNIN_URL: &str = "https://accounts.google.com/ServiceLogin?service=youtube&hl=en&continue=https%3A%2F%2Fwww.youtube.com%2Fsignin%3Faction_handle_signin%3Dtrue%26next%3D%252F";
const SIGNIN_JS: &str = include_str!("../ui/signin.js");

// ---------------------------------------------------------------- globals ----

struct Paths {
    data: PathBuf,
    dl: PathBuf,
    cookies: PathBuf,
    account: PathBuf,
    port: u16,
    token: String,
}
static PATHS: OnceLock<Paths> = OnceLock::new();
fn paths() -> &'static Paths {
    PATHS.get().expect("paths not initialised")
}

static PROXY: Mutex<Option<EventLoopProxy<UserEvent>>> = Mutex::new(None);
fn send(ev: UserEvent) {
    if let Some(p) = PROXY.lock().unwrap().as_ref() {
        let _ = p.send_event(ev);
    }
}
/// Push an event object to the page (`window.__ev`).
fn emit(v: Value) {
    send(UserEvent::Script(format!("window.__ev({v})")));
}

struct Active {
    child: Arc<Mutex<Child>>,
    cancelled: Arc<AtomicBool>,
    meta: Value,
    pct: f64,
    speed: String,
    eta: String,
}
static ACTIVE: LazyLock<Mutex<HashMap<String, Active>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

// ---------------------------------------------------------------- yt-dlp ----

fn exe_name(n: &str) -> String {
    if cfg!(windows) { format!("{n}.exe") } else { n.to_string() }
}

fn tool_path(n: &str) -> PathBuf {
    let name = exe_name(n);
    let mut c: Vec<PathBuf> = Vec::new();
    if let Some(p) = PATHS.get() {
        c.push(p.data.join("bin").join(&name)); // tools installed by first-run setup
    }
    if std::env::var_os("YTLITE_ISOLATE").is_some() {
        return c.into_iter().find(|p| p.is_file()).unwrap_or_else(|| PathBuf::from("__missing__"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(d) = exe.parent() {
            c.push(d.join(&name));
            c.push(d.join("bin").join(&name));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        c.push(cwd.join("bin").join(&name));
    }
    c.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("bin").join(&name));
    c.into_iter().find(|p| p.is_file()).unwrap_or_else(|| PathBuf::from(name))
}

fn no_window(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    #[cfg(not(windows))]
    let _ = cmd;
}

static FFMPEG: AtomicU8 = AtomicU8::new(0); // 0 = unknown, 1 = yes, 2 = no

fn tool_works(name: &str, arg: &str) -> bool {
    let mut c = Command::new(tool_path(name));
    c.arg(arg).stdout(Stdio::null()).stderr(Stdio::null());
    no_window(&mut c);
    c.status().map(|s| s.success()).unwrap_or(false)
}

fn ffmpeg_available() -> bool {
    match FFMPEG.load(Ordering::SeqCst) {
        1 => true,
        2 => false,
        _ => {
            let ok = tool_works("ffmpeg", "-version");
            FFMPEG.store(if ok { 1 } else { 2 }, Ordering::SeqCst);
            ok
        }
    }
}

// ----------------------------------------------------------- first-run setup ----

static SETUP_RUNNING: AtomicBool = AtomicBool::new(false);

fn content_length(url: &str) -> u64 {
    let mut c = Command::new("curl.exe");
    c.args(["-sIL", "--max-time", "25", url]);
    no_window(&mut c);
    let Ok(o) = c.output() else { return 0 };
    String::from_utf8_lossy(&o.stdout)
        .lines()
        .filter_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").and_then(|v| v.trim().parse::<u64>().ok()))
        .last()
        .unwrap_or(0)
}

/// Download with the curl that ships with Windows 10/11, reporting progress by watching the file grow.
fn download(url: &str, dest: &std::path::Path, step: &str) -> Result<(), String> {
    download_kind("setup", url, dest, step)
}

fn download_kind(kind: &str, url: &str, dest: &std::path::Path, step: &str) -> Result<(), String> {
    let total = content_length(url);
    let part = dest.with_extension("part");
    let _ = fs::remove_file(&part);
    let mut c = Command::new("curl.exe");
    c.args(["-L", "--fail", "-sS", "--retry", "2", "--connect-timeout", "20", "-o"]).arg(&part).arg(url).stderr(Stdio::piped()).stdout(Stdio::null());
    no_window(&mut c);
    let mut child = c.spawn().map_err(|e| format!("Couldn't start the downloader ({e})"))?;
    loop {
        if let Some(st) = child.try_wait().map_err(|e| e.to_string())? {
            if !st.success() {
                let mut err = String::new();
                if let Some(mut e) = child.stderr.take() {
                    let _ = e.read_to_string(&mut err);
                }
                let _ = fs::remove_file(&part);
                return Err(err.lines().last().unwrap_or("Download failed").trim().to_string());
            }
            break;
        }
        let got = fs::metadata(&part).map(|m| m.len()).unwrap_or(0);
        let pct = if total > 0 { (got as f64 / total as f64 * 100.0).min(99.0) } else { -1.0 };
        emit(json!({ "type": kind, "step": step, "state": "progress", "done": got, "total": total, "pct": pct }));
        thread::sleep(Duration::from_millis(250));
    }
    fs::rename(&part, dest).map_err(|e| e.to_string())
}

fn install_ytdlp() -> Result<(), String> {
    let bin = paths().data.join("bin");
    fs::create_dir_all(&bin).map_err(|e| e.to_string())?;
    let dest = bin.join("yt-dlp.exe");
    download("https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe", &dest, "ytdlp")?;
    if !tool_works("yt-dlp", "--version") {
        let _ = fs::remove_file(&dest);
        return Err("The downloaded file didn't run".into());
    }
    Ok(())
}

fn install_ffmpeg() -> Result<(), String> {
    let p = paths();
    let bin = p.data.join("bin");
    let tmp = p.data.join("tmp").join("ffmpeg");
    let _ = fs::remove_dir_all(&tmp);
    fs::create_dir_all(&bin).map_err(|e| e.to_string())?;
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let zip = tmp.join("ffmpeg.zip");
    let mut last = String::from("No download source worked");
    for url in [
        "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip",
        "https://github.com/BtbN/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-win64-gpl.zip",
    ] {
        if let Err(e) = download(url, &zip, "ffmpeg") {
            last = e;
            continue;
        }
        emit(json!({ "type": "setup", "step": "ffmpeg", "state": "progress", "pct": 99.0, "unpack": true }));
        let mut c = Command::new("tar.exe");
        c.arg("-xf").arg(&zip).arg("-C").arg(&tmp).args(["--strip-components=2", "*/bin/ffmpeg.exe"]);
        no_window(&mut c);
        let ok = c.status().map(|s| s.success()).unwrap_or(false);
        let exe = tmp.join("ffmpeg.exe");
        if ok && exe.is_file() && fs::copy(&exe, bin.join("ffmpeg.exe")).is_ok() {
            let _ = fs::remove_dir_all(&tmp);
            FFMPEG.store(0, Ordering::SeqCst);
            return if ffmpeg_available() { Ok(()) } else { Err("ffmpeg didn't run".into()) };
        }
        last = "Couldn't unpack ffmpeg".into();
    }
    let _ = fs::remove_dir_all(&tmp);
    Err(last)
}

fn setup_status() -> Value {
    json!({
        "ytdlp": tool_works("yt-dlp", "--version"),
        "ffmpeg": ffmpeg_available(),
        "welcome": paths().data.join("welcome-done").exists(),
    })
}

/// `only`: "" = whatever is missing, "ffmpeg" = just ffmpeg.
fn setup_run(only: &str) -> Result<Value, String> {
    if SETUP_RUNNING.swap(true, Ordering::SeqCst) {
        return Err("Setup is already running".into());
    }
    let only = only.to_string();
    thread::spawn(move || {
        let mut failed = false;
        if only.is_empty() && !tool_works("yt-dlp", "--version") {
            emit(json!({ "type": "setup", "step": "ytdlp", "state": "start" }));
            match install_ytdlp() {
                Ok(()) => emit(json!({ "type": "setup", "step": "ytdlp", "state": "done" })),
                Err(e) => {
                    failed = true;
                    emit(json!({ "type": "setup", "step": "ytdlp", "state": "error", "error": e }));
                }
            }
        }
        let mut ff_err = false;
        if !failed && !ffmpeg_available() {
            emit(json!({ "type": "setup", "step": "ffmpeg", "state": "start" }));
            match install_ffmpeg() {
                Ok(()) => emit(json!({ "type": "setup", "step": "ffmpeg", "state": "done" })),
                Err(e) => {
                    ff_err = true;
                    emit(json!({ "type": "setup", "step": "ffmpeg", "state": "error", "error": e }));
                }
            }
        }
        SETUP_RUNNING.store(false, Ordering::SeqCst);
        emit(json!({ "type": "setup", "step": "all", "state": if failed { "error" } else { "done" }, "ffmpegFailed": ff_err }));
    });
    Ok(json!(true))
}

fn signed_in() -> bool {
    paths().cookies.is_file() && paths().account.is_file()
}

/// A JavaScript runtime (Deno, Node or Bun) that yt-dlp can use to solve YouTube's player challenges.
/// Age-restricted videos and signed-in sessions can't be unlocked without one.
fn js_runtime() -> Option<String> {
    for n in ["deno", "node", "bun"] {
        let p = tool_path(n);
        if p.is_file() {
            return Some(format!("{n}:{}", p.display()));
        }
        if let Some(path) = std::env::var_os("PATH") {
            for d in std::env::split_paths(&path) {
                let f = d.join(exe_name(n));
                if f.is_file() {
                    return Some(format!("{n}:{}", f.display()));
                }
            }
        }
    }
    None
}

/// Keep one row per (host, name, path) in a Netscape cookie file: the domain-wide row wins, then the latest expiry.
/// The web view can hand back a stale host-only copy next to the real one, and yt-dlp then fails on every video.
fn tidy_cookies(text: &str) -> String {
    let mut best: HashMap<(String, String, String), (bool, i64, String)> = HashMap::new();
    let mut order: Vec<(String, String, String)> = Vec::new();
    for line in text.lines() {
        let raw = line.strip_prefix("#HttpOnly_").unwrap_or(line);
        if raw.is_empty() || raw.starts_with('#') {
            continue;
        }
        let f: Vec<&str> = raw.split('\t').collect();
        if f.len() != 7 {
            continue;
        }
        let key = (f[0].trim_start_matches('.').to_string(), f[5].to_string(), f[2].to_string());
        let rank = (f[0].starts_with('.'), f[4].parse::<i64>().unwrap_or(0));
        match best.get(&key) {
            Some((d, e, _)) if (*d, *e) >= rank => {}
            Some(_) => {
                best.insert(key, (rank.0, rank.1, line.to_string()));
            }
            None => {
                order.push(key.clone());
                best.insert(key, (rank.0, rank.1, line.to_string()));
            }
        }
    }
    let mut out = String::from("# Netscape HTTP Cookie File\n");
    for k in order {
        out.push_str(&best[&k].2);
        out.push('\n');
    }
    out
}

fn clean_cookie_file() {
    if let Ok(t) = fs::read_to_string(&paths().cookies) {
        let n = tidy_cookies(&t);
        if n != t {
            let _ = fs::write(&paths().cookies, n);
        }
    }
}

fn run_ytdlp(args: &[String], cookies: bool) -> Result<Value, String> {
    run_ytdlp_opt(args, cookies, false)
}

fn run_ytdlp_opt(args: &[String], cookies: bool, js: bool) -> Result<Value, String> {
    let mut cmd = Command::new(tool_path("yt-dlp"));
    cmd.args(["-J", "--no-warnings", "--socket-timeout", "15"]);
    if cookies && signed_in() {
        clean_cookie_file();
        cmd.arg("--cookies").arg(&paths().cookies);
    }
    if js {
        if let Some(r) = js_runtime() {
            cmd.args(["--js-runtimes", &r]);
        }
    }
    cmd.args(args);
    no_window(&mut cmd);
    let out = cmd.output().map_err(|e| {
        format!("Could not run yt-dlp ({e}). Put yt-dlp.exe next to the app or on your PATH.")
    })?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        let line = err.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("yt-dlp failed");
        return Err(line.trim().to_string());
    }
    serde_json::from_slice(&out.stdout).map_err(|e| format!("Bad yt-dlp output: {e}"))
}

/// Anonymous first; if YouTube gates the video (age check, sign-in, missing formats) retry with the account and a JS runtime.
fn run_gated(args: &[String]) -> Result<Value, String> {
    let e = match run_ytdlp(args, false) {
        Ok(j) => return Ok(j),
        Err(e) => e,
    };
    if !(e.contains("Sign in") || e.contains("format is not available")) {
        return Err(e);
    }
    let signed = signed_in();
    if !signed && e.contains("confirm your age") {
        return Err("This video is age-restricted. Sign in to YTlite (account button, top right) to watch it.".into());
    }
    run_ytdlp_opt(args, signed, true).map_err(|e2| {
        if js_runtime().is_none() && (e2.contains("format is not available") || e2.contains("Sign in")) {
            "This video needs a JavaScript runtime to unlock. Install Node.js (nodejs.org) or Deno, then restart YTlite.".to_string()
        } else {
            e2
        }
    })
}

fn valid_id(id: &str) -> bool {
    id.len() == 11 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
fn s(v: &Value, k: &str) -> String {
    v.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}

fn map_entries(j: &Value) -> Vec<Value> {
    let mut items = Vec::new();
    for e in j.get("entries").and_then(Value::as_array).into_iter().flatten() {
        let id = s(e, "id");
        if !valid_id(&id) {
            continue;
        }
        let thumb = e
            .get("thumbnails")
            .and_then(Value::as_array)
            .and_then(|t| t.last())
            .map(|t| s(t, "url"))
            .filter(|u| !u.is_empty())
            .unwrap_or_else(|| format!("https://i.ytimg.com/vi/{id}/mqdefault.jpg"));
        let live = matches!(s(e, "live_status").as_str(), "is_live" | "is_upcoming");
        items.push(json!({
            "id": id,
            "title": s(e, "title"),
            "channel": if e.get("channel").map_or(false, |c| !c.is_null()) { s(e, "channel") } else { s(e, "uploader") },
            "duration": e.get("duration").and_then(Value::as_f64),
            "views": e.get("view_count").and_then(Value::as_u64),
            "verified": e.get("channel_is_verified").and_then(Value::as_bool).unwrap_or(false),
            "live": live,
            "thumb": thumb,
            "cid": s(e, "channel_id"),
        }));
    }
    items
}

fn pct_encode(s: &str) -> String {
    let mut o = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            o.push(b as char);
        } else {
            o.push_str(&format!("%{b:02X}"));
        }
    }
    o
}

/// YouTube's `sp` search-filter parameter: a tiny protobuf, base64 + url-encoded.
/// sort 0/1/2/3 = relevance/rating/date/views, date 1-5 = hour..year, kind 1 = video, dur 1/2/3 = <4m / >20m / 4-20m.
fn search_sp(sort: u64, date: u64, kind: u64, dur: u64) -> String {
    let mut f = Vec::new();
    if date > 0 {
        f.extend([0x08, date as u8]);
    }
    if kind > 0 {
        f.extend([0x10, kind as u8]);
    }
    if dur > 0 {
        f.extend([0x18, dur as u8]);
    }
    let mut b = Vec::new();
    if sort > 0 {
        b.extend([0x08, sort as u8]);
    }
    if !f.is_empty() {
        b.extend([0x12, f.len() as u8]);
        b.extend(f);
    }
    const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut o = String::new();
    for c in b.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= c.len() {
                o.push(T[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                o.push('=');
            }
        }
    }
    pct_encode(&o)
}

fn search(q: &str, start: u64, count: u64, flt: &Value) -> Result<Value, String> {
    let q = q.trim();
    if q.is_empty() || q.len() > 200 {
        return Err("Empty or too long query".into());
    }
    let end = start + count;
    let g = |k: &str| flt.get(k).and_then(Value::as_u64).unwrap_or(0).min(5);
    let src = if g("sort") + g("date") + g("kind") + g("dur") > 0 {
        format!("https://www.youtube.com/results?search_query={}&sp={}", pct_encode(q), search_sp(g("sort"), g("date"), g("kind"), g("dur")))
    } else {
        format!("ytsearch{end}:{q}")
    };
    let j = run_ytdlp(&["--flat-playlist".into(), "--playlist-items".into(), format!("{}:{}", start + 1, end), src], false)?;
    Ok(json!({ "items": map_entries(&j), "next": start + count }))
}

/// Search-as-you-type suggestions.
fn suggest(q: &str) -> Result<Value, String> {
    let q = q.trim();
    if q.is_empty() || q.len() > 100 {
        return Ok(json!([]));
    }
    let mut c = Command::new("curl.exe");
    c.args(["-s", "--max-time", "5", &format!("https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q={}", pct_encode(q))]);
    no_window(&mut c);
    let out = c.output().map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_slice(&out.stdout).map_err(|_| "no suggestions".to_string())?;
    Ok(v.get(1).cloned().unwrap_or(json!([])))
}

fn oembed(id: &str) -> Result<Value, String> {
    if !valid_id(id) {
        return Err("Invalid video id".into());
    }
    let mut c = Command::new("curl.exe");
    c.args(["-s", "--max-time", "8", &format!("https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D{id}")]);
    no_window(&mut c);
    let out = c.output().map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_slice(&out.stdout).map_err(|_| "Not available".to_string())?;
    Ok(json!({ "title": s(&v, "title"), "channel": s(&v, "author_name"), "thumb": format!("https://i.ytimg.com/vi/{id}/mqdefault.jpg") }))
}

#[cfg(windows)]
fn disk_free(dir: &std::path::Path) -> (u64, u64) {
    use std::os::windows::ffi::OsStrExt;
    unsafe extern "system" {
        fn GetDiskFreeSpaceExW(dir: *const u16, free: *mut u64, total: *mut u64, total_free: *mut u64) -> i32;
    }
    let w: Vec<u16> = dir.as_os_str().encode_wide().chain(Some(0)).collect();
    let (mut free, mut total, mut tf) = (0u64, 0u64, 0u64);
    let ok = unsafe { GetDiskFreeSpaceExW(w.as_ptr(), &mut free, &mut total, &mut tf) };
    if ok != 0 { (free, total) } else { (0, 0) }
}
#[cfg(not(windows))]
fn disk_free(_dir: &std::path::Path) -> (u64, u64) {
    (0, 0)
}

/// Personalised feeds from the signed-in account ("rec" = recommendations, "subs" = subscriptions).
fn feed(kind: &str, start: u64, count: u64) -> Result<Value, String> {
    if !signed_in() {
        return Err("Sign in to see this feed".into());
    }
    let url = match kind {
        "rec" => ":ytrec",
        "subs" => ":ytsubs",
        _ => return Err("Unknown feed".into()),
    };
    let j = run_ytdlp(
        &["--flat-playlist".into(), "--playlist-items".into(), format!("{}:{}", start + 1, start + count), url.into()],
        true,
    )?;
    Ok(json!({ "items": map_entries(&j), "next": start + count }))
}

fn info(id: &str) -> Result<Value, String> {
    if !valid_id(id) {
        return Err("Invalid video id".into());
    }
    let url = format!("https://www.youtube.com/watch?v={id}");
    // Anonymous first; only fall back to the account for age/sign-in gated videos.
    let j = run_gated(&["--no-playlist".into(), url])?;
    if j.get("is_live").and_then(Value::as_bool).unwrap_or(false) {
        return Err("Live streams aren't supported yet".into());
    }
    let formats = j.get("formats").and_then(Value::as_array).cloned().unwrap_or_default();
    let f64k = |f: &Value, k: &str| f.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    let starts = |f: &Value, k: &str, p: &str| s(f, k).starts_with(p);
    let https = |f: &Value| s(f, "protocol") == "https" && !s(f, "url").is_empty();

    let mut video: Vec<(u64, f64, String)> = Vec::new();
    for f in &formats {
        if https(f) && starts(f, "vcodec", "avc1") && s(f, "acodec") == "none" && s(f, "ext") == "mp4" {
            let h = f.get("height").and_then(Value::as_u64).unwrap_or(0);
            let tbr = f64k(f, "tbr");
            if h == 0 {
                continue;
            }
            match video.iter_mut().find(|(hh, _, _)| *hh == h) {
                Some(slot) if slot.1 < tbr => *slot = (h, tbr, s(f, "url")),
                Some(_) => {}
                None => video.push((h, tbr, s(f, "url"))),
            }
        }
    }
    // Heights that H.264 doesn't offer (1440p, 4K) come as VP9 in WebM, which WebView2 plays fine.
    for f in &formats {
        if https(f) && starts(f, "vcodec", "vp") && s(f, "acodec") == "none" && s(f, "ext") == "webm" {
            let h = f.get("height").and_then(Value::as_u64).unwrap_or(0);
            if h >= 360 && !video.iter().any(|(hh, _, _)| *hh == h) {
                let best = formats
                    .iter()
                    .filter(|g| https(g) && starts(g, "vcodec", "vp") && s(g, "acodec") == "none" && s(g, "ext") == "webm" && g.get("height").and_then(Value::as_u64) == Some(h))
                    .max_by(|a, b| f64k(a, "tbr").partial_cmp(&f64k(b, "tbr")).unwrap_or(std::cmp::Ordering::Equal));
                if let Some(g) = best {
                    video.push((h, f64k(g, "tbr"), s(g, "url")));
                }
            }
        }
    }
    video.sort_by_key(|(h, _, _)| *h);
    let audio = formats
        .iter()
        .filter(|f| https(f) && starts(f, "acodec", "mp4a") && s(f, "vcodec") == "none")
        .max_by(|a, b| f64k(a, "abr").partial_cmp(&f64k(b, "abr")).unwrap_or(std::cmp::Ordering::Equal))
        .map(|f| s(f, "url"));
    let progressive = formats
        .iter()
        .filter(|f| https(f) && s(f, "ext") == "mp4" && s(f, "vcodec") != "none" && s(f, "acodec") != "none")
        .max_by_key(|f| f.get("height").and_then(Value::as_u64).unwrap_or(0))
        .map(|f| json!({ "url": s(f, "url"), "h": f.get("height").and_then(Value::as_u64).unwrap_or(0) }));
    if video.is_empty() && progressive.is_none() {
        return Err("No playable stream found for this video".into());
    }
    let chapters: Vec<Value> = j
        .get("chapters")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|c| json!({ "t": f64k(c, "start_time"), "e": f64k(c, "end_time"), "title": s(c, "title") }))
        .collect();

    Ok(json!({
        "id": id, "title": s(&j, "title"), "channel": s(&j, "channel"), "cid": s(&j, "channel_id"),
        "subs": j.get("channel_follower_count").and_then(Value::as_u64),
        "views": j.get("view_count").and_then(Value::as_u64),
        "likes": j.get("like_count").and_then(Value::as_u64),
        "date": s(&j, "upload_date"), "duration": j.get("duration").and_then(Value::as_f64).unwrap_or(0.0),
        "description": s(&j, "description"),
        "thumb": format!("https://i.ytimg.com/vi/{id}/maxresdefault.jpg"),
        "video": video.iter().map(|(h, _, u)| json!({ "h": h, "url": u })).collect::<Vec<_>>(),
        "audio": audio, "progressive": progressive, "chapters": chapters,
    }))
}

// ------------------------------------------------------------------ updates ----

const REPO: &str = "imnotfisy/YTlite";

fn update_base() -> String {
    std::env::var("YTLITE_UPDATE_URL").unwrap_or_else(|_| format!("https://raw.githubusercontent.com/{REPO}/refs/heads/main"))
}

fn ver_nums(v: &str) -> Vec<u64> {
    v.trim().trim_start_matches('v').split(['.', '-']).map(|n| n.parse().unwrap_or(0)).collect()
}
fn is_newer(a: &str, b: &str) -> bool {
    let (x, y) = (ver_nums(a), ver_nums(b));
    for i in 0..x.len().max(y.len()) {
        let (p, q) = (x.get(i).copied().unwrap_or(0), y.get(i).copied().unwrap_or(0));
        if p != q {
            return p > q;
        }
    }
    false
}

fn update_check() -> Result<Value, String> {
    let mut c = Command::new("curl.exe");
    c.args(["-s", "-L", "--fail", "--max-time", "10", "-A", "YTlite-Updater", &format!("{}/version.json?t={}", update_base(), SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0))]);
    no_window(&mut c);
    let o = c.output().map_err(|e| format!("Couldn't check for updates ({e})"))?;
    if !o.status.success() {
        return Err("Couldn't reach the update server. Check your connection.".into());
    }
    let text = String::from_utf8_lossy(&o.stdout).trim_start_matches('\u{feff}').to_string();
    let v: Value = serde_json::from_str(&text).map_err(|_| "The update information was unreadable".to_string())?;
    let version = s(&v, "version");
    let current = env!("CARGO_PKG_VERSION");
    Ok(json!({ "current": current, "version": version, "url": s(&v, "downloadUrl"), "notes": s(&v, "notes"), "available": !version.is_empty() && is_newer(&version, current) }))
}

/// Download the new installer and hand over to it; this program then exits so the files can be replaced.
fn update_install(url: &str) -> Result<Value, String> {
    let ok_url = url.starts_with(&format!("https://github.com/{REPO}/releases/download/")) || (std::env::var_os("YTLITE_UPDATE_URL").is_some() && url.starts_with("http://127.0.0.1"));
    if !ok_url || !url.to_lowercase().ends_with(".exe") {
        return Err("That download address isn't one YTlite trusts.".into());
    }
    let url = url.to_string();
    thread::spawn(move || {
        let dest = std::env::temp_dir().join(format!("YTlite-update-{}.exe", std::process::id()));
        let _ = fs::remove_file(&dest);
        let res = download_kind("update", &url, &dest, "installer");
        let valid = res.is_ok() && fs::metadata(&dest).map(|m| m.len() > 1_000_000).unwrap_or(false) && fs::read(&dest).map(|b| b.starts_with(b"MZ")).unwrap_or(false);
        if !valid {
            let _ = fs::remove_file(&dest);
            emit(json!({ "type": "update", "state": "error", "error": res.err().unwrap_or_else(|| "The download didn't work. Try again.".into()) }));
            return;
        }
        emit(json!({ "type": "update", "state": "ready" }));
        thread::sleep(Duration::from_millis(900));
        let mut c = Command::new(&dest);
        c.arg("--update");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0000_0008 | 0x0000_0200); // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
        }
        match c.spawn() {
            Ok(_) => std::process::exit(0),
            Err(e) => emit(json!({ "type": "update", "state": "error", "error": e.to_string() })),
        }
    });
    Ok(json!(true))
}

// ------------------------------------------------- channels, comments, captions ----

fn valid_cid(c: &str) -> bool {
    c.len() == 24 && c.starts_with("UC") && c.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

static AVATARS: LazyLock<Mutex<HashMap<String, String>>> = LazyLock::new(|| {
    let m = fs::read_to_string(paths().data.join("avatars.json"))
        .ok()
        .and_then(|t| serde_json::from_str::<HashMap<String, String>>(&t).ok())
        .unwrap_or_default();
    Mutex::new(m)
});

fn remember_avatar(cid: &str, url: &str) {
    if url.is_empty() {
        return;
    }
    let mut m = AVATARS.lock().unwrap();
    m.insert(cid.to_string(), url.to_string());
    if m.len() > 4000 {
        m.clear(); // crude cap so the cache file can't grow without bound
        m.insert(cid.to_string(), url.to_string());
    }
    let _ = fs::write(paths().data.join("avatars.json"), serde_json::to_string(&*m).unwrap_or_default());
}

/// Square avatar URL at a sensible size (the API hands out "=s0" originals).
fn sized_avatar(u: &str) -> String {
    match u.rfind("=s") {
        Some(i) => format!("{}=s176-c-k-c0x00ffffff-no-rj", &u[..i]),
        None => u.to_string(),
    }
}

fn avatar_of(j: &Value) -> String {
    j.get("thumbnails")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .find(|t| s(t, "id") == "avatar_uncropped")
        .map(|t| sized_avatar(&s(t, "url")))
        .unwrap_or_default()
}

fn avatar(cid: &str) -> Result<Value, String> {
    if !valid_cid(cid) {
        return Err("Invalid channel".into());
    }
    if let Some(u) = AVATARS.lock().unwrap().get(cid) {
        return Ok(json!({ "url": u }));
    }
    let j = run_ytdlp(&["--flat-playlist".into(), "--playlist-items".into(), "1:1".into(), format!("https://www.youtube.com/channel/{cid}/videos")], false)?;
    let u = avatar_of(&j);
    remember_avatar(cid, &u);
    Ok(json!({ "url": u }))
}

fn channel(cid: &str, tab: &str, start: u64, count: u64) -> Result<Value, String> {
    if !valid_cid(cid) {
        return Err("Invalid channel".into());
    }
    let tab = if tab == "streams" { "streams" } else { "videos" };
    let j = run_ytdlp(
        &["--flat-playlist".into(), "--playlist-items".into(), format!("{}:{}", start + 1, start + count), format!("https://www.youtube.com/channel/{cid}/{tab}")],
        false,
    )?;
    let av = avatar_of(&j);
    remember_avatar(cid, &av);
    let banner = j
        .get("thumbnails")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .find(|t| s(t, "id") == "banner_uncropped")
        .map(|t| format!("{}=w1707", s(t, "url").trim_end_matches("=s0")))
        .unwrap_or_default();
    let mut items = map_entries(&j);
    let name = s(&j, "channel");
    for it in &mut items {
        it["cid"] = json!(cid);
        if it["channel"].as_str().unwrap_or("").is_empty() {
            it["channel"] = json!(name);
        }
    }
    Ok(json!({
        "cid": cid, "name": name, "handle": s(&j, "uploader_id"), "avatar": av, "banner": banner,
        "subs": j.get("channel_follower_count").and_then(Value::as_u64), "verified": j.get("channel_is_verified").and_then(Value::as_bool).unwrap_or(false),
        "description": s(&j, "description"), "items": items, "next": start + count,
    }))
}

fn comments(id: &str, sort: &str) -> Result<Value, String> {
    if !valid_id(id) {
        return Err("Invalid video id".into());
    }
    let sort = if sort == "new" { "new" } else { "top" };
    let j = run_gated(&[
        "--no-playlist".into(),
        "--skip-download".into(),
        "--write-comments".into(),
        "--extractor-args".into(),
        format!("youtube:max_comments=40,40,0,0;comment_sort={sort}"),
        format!("https://www.youtube.com/watch?v={id}"),
    ])?;
    let list: Vec<Value> = j
        .get("comments")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|c| c.get("parent").and_then(Value::as_str) == Some("root"))
        .map(|c| {
            json!({
                "author": s(c, "author"), "avatar": s(c, "author_thumbnail"), "text": s(c, "text"),
                "likes": c.get("like_count").and_then(Value::as_u64).unwrap_or(0), "when": s(c, "_time_text"),
                "pinned": c.get("is_pinned").and_then(Value::as_bool).unwrap_or(false),
                "owner": c.get("author_is_uploader").and_then(Value::as_bool).unwrap_or(false),
            })
        })
        .collect();
    Ok(json!({ "items": list, "total": j.get("comment_count").and_then(Value::as_u64) }))
}

/// Captions via yt-dlp (WebVTT text); the UI parses it into clickable lines.
fn transcript(id: &str) -> Result<Value, String> {
    if !valid_id(id) {
        return Err("Invalid video id".into());
    }
    let dir = paths().data.join("tmp");
    let _ = fs::create_dir_all(&dir);
    let mut c = Command::new(tool_path("yt-dlp"));
    c.args(["--skip-download", "--write-subs", "--write-auto-subs", "--sub-langs", "en.*,en", "--sub-format", "vtt", "--no-warnings", "--socket-timeout", "15", "-o"])
        .arg(dir.join("%(id)s"))
        .arg(format!("https://www.youtube.com/watch?v={id}"));
    no_window(&mut c);
    c.output().map_err(|e| e.to_string())?;
    let mut text = None;
    for e in fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
        let n = e.file_name().to_string_lossy().to_string();
        if n.starts_with(id) && n.ends_with(".vtt") {
            if text.is_none() {
                text = fs::read_to_string(e.path()).ok();
            }
            let _ = fs::remove_file(e.path());
        }
    }
    text.map(|t| json!({ "vtt": t })).ok_or_else(|| "No captions available for this video".into())
}

fn ytdlp_update() -> Result<Value, String> {
    let mut c = Command::new(tool_path("yt-dlp"));
    c.arg("-U");
    no_window(&mut c);
    let o = c.output().map_err(|e| e.to_string())?;
    let out = String::from_utf8_lossy(&o.stdout).to_string() + &String::from_utf8_lossy(&o.stderr);
    let line = out.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("").trim().to_string();
    if !o.status.success() {
        return Err(if line.is_empty() { "Update failed".into() } else { line });
    }
    Ok(json!({ "message": line }))
}

// ------------------------------------------------------------- downloads ----

fn downloaded_ids() -> HashSet<String> {
    let mut set = HashSet::new();
    if let Ok(rd) = fs::read_dir(&paths().dl) {
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if let Some(id) = n.strip_suffix(".meta.json") {
                if valid_id(id) {
                    set.insert(id.to_string());
                }
            }
        }
    }
    set
}

fn remove_files_for(id: &str) {
    if !valid_id(id) {
        return;
    }
    let prefix = format!("{id}.");
    if let Ok(rd) = fs::read_dir(&paths().dl) {
        for e in rd.flatten() {
            if e.file_name().to_string_lossy().starts_with(&prefix) {
                let _ = fs::remove_file(e.path());
            }
        }
    }
}

fn file_url(name: &str) -> String {
    let p = paths();
    format!("http://127.0.0.1:{}/{}/{}", p.port, p.token, name)
}

fn dl_list() -> Value {
    let p = paths();
    let mut items = Vec::new();
    let mut bytes = 0u64;
    for id in downloaded_ids() {
        let Ok(txt) = fs::read_to_string(p.dl.join(format!("{id}.meta.json"))) else { continue };
        let Ok(mut m) = serde_json::from_str::<Value>(&txt) else { continue };
        let ext = s(&m, "ext");
        let size = fs::metadata(p.dl.join(format!("{id}.{ext}"))).map(|x| x.len()).unwrap_or(0);
        if size == 0 {
            continue;
        }
        bytes += size;
        m["size"] = json!(size);
        m["url"] = json!(file_url(&format!("{id}.{ext}")));
        let t = s(&m, "thumb_ext");
        m["thumb"] = if t.is_empty() { Value::Null } else { json!(file_url(&format!("{id}.{t}"))) };
        let sf = s(&m, "subs_file");
        m["subs"] = if sf.is_empty() { Value::Null } else { json!(file_url(&format!("{id}.{sf}"))) };
        items.push(m);
    }
    items.sort_by_key(|m| std::cmp::Reverse(m.get("added").and_then(Value::as_u64).unwrap_or(0)));
    let active: Vec<Value> = ACTIVE
        .lock()
        .unwrap()
        .iter()
        .map(|(id, a)| json!({ "id": id, "pct": a.pct, "speed": a.speed, "eta": a.eta, "meta": a.meta }))
        .collect();
    {
        let (free, total) = disk_free(&p.dl);
        json!({ "items": items, "active": active, "max": null, "bytes": bytes, "dir": p.dl.to_string_lossy(), "ffmpeg": ffmpeg_available(), "free": free, "total": total })
    }
}

fn dl_start(id: &str, o: &Value, mut meta: Value) -> Result<Value, String> {
    let quality = o.get("quality").and_then(Value::as_u64).unwrap_or(720);
    let audio = s(o, "kind") == "audio";
    let afmt = if s(o, "afmt") == "mp3" { "mp3" } else { "m4a" };
    let subs = o.get("subs").and_then(Value::as_bool).unwrap_or(false);
    let embed = o.get("embed").and_then(Value::as_bool).unwrap_or(false);
    meta["kind"] = json!(if audio { "audio" } else { "video" });
    if !valid_id(id) {
        return Err("Invalid video id".into());
    }
    let p = paths();
    let mut act = ACTIVE.lock().unwrap();
    let done = downloaded_ids();
    if act.contains_key(id) {
        return Err("Already downloading".into());
    }
    if done.contains(id) {
        return Err("Already downloaded".into());
    }
    let (free, total) = disk_free(&p.dl);
    let need = DISK_RESERVE + act.len() as u64 * 512 * 1024 * 1024;
    if total > 0 && free < need {
        return Err(format!("Not enough disk space ({:.1} GB free). Free up some space or remove a download.", free as f64 / 1e9));
    }
    fs::create_dir_all(&p.dl).map_err(|e| e.to_string())?;
    remove_files_for(id); // stale partials

    let q = quality.clamp(240, 2160);
    let ff = ffmpeg_available();
    if audio && !ff && afmt == "mp3" {
        return Err("MP3 needs ffmpeg. Install it in Settings → Downloads, or pick M4A.".into());
    }
    let fmt = if audio {
        "ba[ext=m4a]/ba".to_string()
    } else if ff && q > 1080 {
        format!("bv*[height<={q}]+ba[ext=m4a]/b[height<={q}]/b") // 1440p / 4K come as VP9 or AV1, merged into mkv
    } else if ff {
        format!("bv*[height<={q}][ext=mp4][vcodec^=avc1]+ba[ext=m4a]/b[height<={q}][ext=mp4]/b[ext=mp4]/b")
    } else {
        "b[ext=mp4]/b".to_string()
    };
    let mut cmd = Command::new(tool_path("yt-dlp"));
    cmd.args(["--no-playlist", "--no-warnings", "--newline", "--retries", "5", "--socket-timeout", "15", "--write-info-json", "--write-thumbnail"]);
    if audio {
        if ff {
            cmd.args(["-x", "--audio-format", afmt, "--audio-quality", "0", "--embed-metadata"]);
        }
    } else {
        cmd.args(["--merge-output-format", if q > 1080 { "mkv" } else { "mp4" }]);
    }
    cmd.args([
        "--progress-template",
        "ytb:%(progress.status)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(progress.filename)s",
        "-f", &fmt, "-o",
    ])
    .arg(p.dl.join("%(id)s.%(ext)s"))
    .arg(format!("https://www.youtube.com/watch?v={id}"))
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());
    if ff {
        if let Some(dir) = tool_path("ffmpeg").parent().filter(|d| !d.as_os_str().is_empty()) {
            cmd.arg("--ffmpeg-location").arg(dir);
        }
    }
    no_window(&mut cmd);
    let mut child = cmd.spawn().map_err(|e| format!("Could not start yt-dlp: {e}"))?;
    let stdout = child.stdout.take().unwrap();
    let stderr = child.stderr.take().unwrap();
    let child = Arc::new(Mutex::new(child));
    let cancelled = Arc::new(AtomicBool::new(false));
    act.insert(id.to_string(), Active { child: child.clone(), cancelled: cancelled.clone(), meta, pct: 0.0, speed: String::new(), eta: String::new() });
    drop(act);

    let last_err = Arc::new(Mutex::new(String::new()));
    {
        let last_err = last_err.clone();
        thread::spawn(move || {
            for l in BufReader::new(stderr).lines().flatten() {
                if !l.trim().is_empty() {
                    *last_err.lock().unwrap() = l.trim().to_string();
                }
            }
        });
    }
    let id = id.to_string();
    thread::spawn(move || {
        let mut stages = if ff { 2.0 } else { 1.0 };
        let mut stage = -1.0f64;
        let mut cur_file = String::new();
        let mut last_emit = Instant::now() - Duration::from_secs(1);
        for line in BufReader::new(stdout).lines().flatten() {
            if let Some(rest) = line.split("format(s):").nth(1) {
                stages = 1.0 + rest.matches('+').count() as f64;
                continue;
            }
            let Some(rest) = line.strip_prefix("ytb:") else { continue };
            let f: Vec<&str> = rest.split('|').collect();
            if f.len() < 7 {
                continue;
            }
            let num = |i: usize| f[i].trim().parse::<f64>().ok();
            if f[6] != cur_file {
                cur_file = f[6].to_string();
                stage += 1.0;
            }
            let total = num(2).or(num(3)).unwrap_or(0.0);
            let frac = if f[0] == "finished" { 1.0 } else if total > 0.0 { (num(1).unwrap_or(0.0) / total).clamp(0.0, 1.0) } else { 0.0 };
            let pct = (((stage.max(0.0) + frac) / stages) * 100.0).clamp(0.0, 99.0);
            let speed = num(4).map(|b| format!("{:.1} MB/s", b / 1_048_576.0)).unwrap_or_default();
            let eta = num(5).map(|e| format!("{}:{:02}", e as u64 / 60, e as u64 % 60)).unwrap_or_default();
            if let Some(a) = ACTIVE.lock().unwrap().get_mut(&id) {
                a.pct = pct;
                a.speed = speed.clone();
                a.eta = eta.clone();
            }
            if last_emit.elapsed() > Duration::from_millis(350) {
                last_emit = Instant::now();
                emit(json!({ "type": "dl", "id": id, "state": "progress", "pct": pct, "speed": speed, "eta": eta }));
            }
        }
        let status = child.lock().unwrap().wait();
        // the card stays in "downloading" until the file is completely finished (captions, tagging), so it never vanishes for a moment
        let drop_active = || {
            ACTIVE.lock().unwrap().remove(&id);
        };
        if cancelled.load(Ordering::SeqCst) {
            drop_active();
            remove_files_for(&id);
            emit(json!({ "type": "dl", "id": id, "state": "cancelled" }));
            return;
        }
        match status {
            Ok(st) if st.success() => match {
                // captions are best effort: a rate limit or a video without captions must never fail the download
                if subs && !audio {
                    let mut c = Command::new(tool_path("yt-dlp"));
                    c.args(["--no-playlist", "--no-warnings", "--skip-download", "--write-subs", "--write-auto-subs", "--sub-langs", "en,en-orig", "--sub-format", "vtt", "--convert-subs", "vtt", "-o"])
                        .arg(paths().dl.join("%(id)s.%(ext)s"))
                        .arg(format!("https://www.youtube.com/watch?v={id}"))
                        .stdout(Stdio::null())
                        .stderr(Stdio::null());
                    no_window(&mut c);
                    let _ = c.status();
                }
                let r = finalize(&id, audio, subs && embed);
                drop_active();
                r
            } {
                Ok(()) => emit(json!({ "type": "dl", "id": id, "state": "done" })),
                Err(e) => {
                    remove_files_for(&id);
                    emit(json!({ "type": "dl", "id": id, "state": "error", "error": e }));
                }
            },
            _ => {
                drop_active();
                remove_files_for(&id);
                let e = last_err.lock().unwrap().clone();
                emit(json!({ "type": "dl", "id": id, "state": "error", "error": if e.is_empty() { "Download failed".to_string() } else { e } }));
            }
        }
    });
    Ok(json!(true))
}

/// Turn yt-dlp's output into a compact `<id>.meta.json` and drop the big info json.
fn finalize(id: &str, audio: bool, embed: bool) -> Result<(), String> {
    let p = paths();
    let info: Value = fs::read_to_string(p.dl.join(format!("{id}.info.json")))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or(Value::Null);
    let mut ext = String::new();
    let mut thumb_ext = String::new();
    let mut subs = String::new();
    let media: &[&str] = if audio { &["m4a", "mp3", "opus", "ogg", "aac", "webm"] } else { &["mp4", "webm", "mkv"] };
    for e in fs::read_dir(&p.dl).map_err(|e| e.to_string())?.flatten() {
        let n = e.file_name().to_string_lossy().to_string();
        let Some(rest) = n.strip_prefix(&format!("{id}.")) else { continue };
        if media.contains(&rest) && (ext.is_empty() || media.iter().position(|m| *m == rest) < media.iter().position(|m| *m == ext)) {
            ext = rest.to_string();
        }
        if matches!(rest, "webp" | "jpg" | "jpeg" | "png") {
            thumb_ext = rest.to_string();
        }
        if rest.ends_with(".vtt") && (subs.is_empty() || rest.starts_with("en.") && !subs.starts_with("en.")) {
            subs = rest.to_string();
        }
    }
    if ext.is_empty() {
        return Err("The download finished but no file was produced".into());
    }
    // optionally bake the captions into the file too (mp4 only), so other players show them
    if embed && !subs.is_empty() && ext == "mp4" && ffmpeg_available() {
        let src = p.dl.join(format!("{id}.mp4"));
        let tmp = p.dl.join(format!("{id}.sub.tmp.mp4"));
        let mut c = Command::new(tool_path("ffmpeg"));
        c.args(["-y", "-loglevel", "error", "-i"]).arg(&src).arg("-i").arg(p.dl.join(format!("{id}.{subs}")));
        c.args(["-map", "0", "-map", "1", "-c", "copy", "-c:s", "mov_text", "-metadata:s:s:0", "language=eng"]).arg(&tmp);
        no_window(&mut c);
        if c.status().map(|s| s.success()).unwrap_or(false) && fs::metadata(&tmp).map(|m| m.len() > 1000).unwrap_or(false) {
            let _ = fs::rename(&tmp, &src);
        } else {
            let _ = fs::remove_file(&tmp);
        }
    }
    let meta = json!({
        "id": id, "title": s(&info, "title"), "channel": if s(&info, "channel").is_empty() { s(&info, "uploader") } else { s(&info, "channel") },
        "duration": info.get("duration").and_then(Value::as_f64), "views": info.get("view_count").and_then(Value::as_u64),
        "date": s(&info, "upload_date"), "height": info.get("height").and_then(Value::as_u64),
        "description": s(&info, "description").chars().take(4000).collect::<String>(),
        "ext": ext, "thumb_ext": thumb_ext, "subs_file": subs, "kind": if audio { "audio" } else { "video" },
        "added": SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0),
    });
    fs::write(p.dl.join(format!("{id}.meta.json")), meta.to_string()).map_err(|e| e.to_string())?;
    let _ = fs::remove_file(p.dl.join(format!("{id}.info.json")));
    Ok(())
}

fn dl_cancel(id: &str) -> Result<Value, String> {
    let act = ACTIVE.lock().unwrap();
    let a = act.get(id).ok_or("No such download")?;
    a.cancelled.store(true, Ordering::SeqCst);
    let _ = a.child.lock().unwrap().kill();
    Ok(json!(true))
}

fn dl_delete(id: &str) -> Result<Value, String> {
    if ACTIVE.lock().unwrap().contains_key(id) {
        return dl_cancel(id);
    }
    remove_files_for(id);
    Ok(json!(true))
}

fn dl_clear() -> Result<Value, String> {
    let ids: Vec<String> = ACTIVE.lock().unwrap().keys().cloned().collect();
    for id in ids {
        let _ = dl_cancel(&id);
    }
    for id in downloaded_ids() {
        remove_files_for(&id);
    }
    Ok(json!(true))
}

// ---------------------------------------------- loopback file server (Range) ----

fn content_type(ext: &str) -> &'static str {
    match ext {
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "webp" => "image/webp",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "m4a" | "aac" => "audio/mp4",
        "mp3" => "audio/mpeg",
        "opus" | "ogg" => "audio/ogg",
        "vtt" => "text/vtt; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn handle_conn(mut sock: TcpStream) -> std::io::Result<()> {
    sock.set_read_timeout(Some(Duration::from_secs(15)))?;
    let mut r = BufReader::new(sock.try_clone()?);
    let mut line = String::new();
    r.read_line(&mut line)?;
    let mut range = None;
    loop {
        let mut h = String::new();
        if r.read_line(&mut h)? == 0 || h.trim().is_empty() {
            break;
        }
        if let Some(v) = h.to_ascii_lowercase().strip_prefix("range:") {
            range = Some(v.trim().to_string());
        }
    }
    let mut parts = line.split_whitespace();
    let (method, target) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
    let reply = |sock: &mut TcpStream, code: &str| sock.write_all(format!("HTTP/1.1 {code}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes());
    if method != "GET" && method != "HEAD" {
        return reply(&mut sock, "405 Method Not Allowed");
    }
    let p = paths();
    let rest = target.trim_start_matches('/');
    let Some((tok, name)) = rest.split_once('/') else { return reply(&mut sock, "404 Not Found") };
    let name = name.split('?').next().unwrap_or("");
    let valid_name = name.len() > 12
        && name.is_char_boundary(11)
        && valid_id(&name[..11])
        && name.as_bytes()[11] == b'.'
        && (matches!(&name[12..], "mp4" | "webm" | "mkv" | "webp" | "jpg" | "jpeg" | "png" | "m4a" | "mp3" | "opus" | "ogg" | "aac")
            || (name.ends_with(".vtt") && name[12..].chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')));
    if tok != p.token || !valid_name {
        return reply(&mut sock, "404 Not Found");
    }
    let Ok(mut f) = fs::File::open(p.dl.join(name)) else { return reply(&mut sock, "404 Not Found") };
    let len = f.metadata()?.len();
    let (mut start, mut end) = (0u64, len.saturating_sub(1));
    let mut partial = false;
    if let Some(rv) = range.as_deref().and_then(|r| r.strip_prefix("bytes=")) {
        let (a, b) = rv.split_once('-').unwrap_or(("", ""));
        if a.is_empty() {
            let n: u64 = b.parse().unwrap_or(0);
            start = len.saturating_sub(n);
        } else {
            start = a.parse().unwrap_or(0);
            if let Ok(e) = b.parse::<u64>() {
                end = e.min(len.saturating_sub(1));
            }
        }
        if start > end || start >= len {
            return sock.write_all(format!("HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{len}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes());
        }
        partial = true;
    }
    let n = if len == 0 { 0 } else { end - start + 1 };
    let ext = name.rsplit('.').next().unwrap_or("");
    let mut head = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nAccept-Ranges: bytes\r\nContent-Length: {n}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n",
        if partial { "206 Partial Content" } else { "200 OK" },
        content_type(ext)
    );
    if partial {
        head.push_str(&format!("Content-Range: bytes {start}-{end}/{len}\r\n"));
    }
    head.push_str("\r\n");
    sock.write_all(head.as_bytes())?;
    if method == "HEAD" {
        return Ok(());
    }
    f.seek(SeekFrom::Start(start))?;
    let mut left = n;
    let mut buf = vec![0u8; 256 * 1024];
    while left > 0 {
        let want = buf.len().min(left as usize);
        let got = f.read(&mut buf[..want])?;
        if got == 0 {
            break;
        }
        sock.write_all(&buf[..got])?;
        left -= got as u64;
    }
    Ok(())
}

// ------------------------------------------------------------ account ----

fn account_json() -> Value {
    if !signed_in() {
        return json!({ "signed": false });
    }
    let mut v: Value = fs::read_to_string(&paths().account).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(json!({}));
    v["signed"] = json!(true);
    v
}

/// Dump the webview's Google/YouTube cookies into a Netscape cookie file for yt-dlp.
/// Returns true if an authenticated session is present.
fn harvest_cookies(wv: &wry::WebView) -> bool {
    let Ok(cookies) = wv.cookies() else { return false };
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
    let mut out = String::from("# Netscape HTTP Cookie File\n");
    let mut auth = false;
    for c in cookies {
        let d = c.domain().unwrap_or("");
        let host = d.trim_start_matches('.');
        if !(host.ends_with("youtube.com") || host.ends_with("google.com")) {
            continue;
        }
        if matches!(c.name(), "SAPISID" | "__Secure-3PAPISID" | "SID" | "__Secure-3PSID") {
            auth = true;
        }
        let exp = c.expires_datetime().map(|t| t.unix_timestamp()).unwrap_or(now + 31_536_000);
        out.push_str(&format!(
            "{}{}\t{}\t{}\t{}\t{}\t{}\t{}\n",
            if c.http_only() == Some(true) { "#HttpOnly_" } else { "" },
            d,
            if d.starts_with('.') { "TRUE" } else { "FALSE" },
            c.path().unwrap_or("/"),
            if c.secure() == Some(true) { "TRUE" } else { "FALSE" },
            exp,
            c.name(),
            c.value()
        ));
    }
    if auth {
        let _ = fs::write(&paths().cookies, tidy_cookies(&out));
    }
    auth
}

fn sign_out_cleanup(wv: &wry::WebView) {
    if let Ok(cookies) = wv.cookies() {
        for c in cookies {
            let host = c.domain().unwrap_or("").trim_start_matches('.').to_string();
            if host.ends_with("youtube.com") || host.ends_with("google.com") {
                let _ = wv.delete_cookie(&c);
            }
        }
    }
    let _ = fs::remove_file(&paths().cookies);
    let _ = fs::remove_file(&paths().account);
}

// ------------------------------------------------------------ commands ----

fn handle(msg: &Value) -> Result<Value, String> {
    let cmd = msg.get("cmd").and_then(Value::as_str).unwrap_or("");
    let text = |k: &str| msg.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    let num = |k: &str, d: u64| msg.get(k).and_then(Value::as_u64).unwrap_or(d);
    match cmd {
        "search" => search(&text("q"), num("start", 0), num("count", 24).clamp(1, 50), msg.get("f").unwrap_or(&Value::Null)),
        "suggest" => suggest(&text("q")),
        "oembed" => oembed(&text("id")),
        "feed" => feed(&text("kind"), num("start", 0), num("count", 24).clamp(1, 50)),
        "info" => info(&text("id")),
        "avatar" => avatar(&text("cid")),
        "channel" => channel(&text("cid"), &text("tab"), num("start", 0), num("count", 24).clamp(1, 50)),
        "comments" => comments(&text("id"), &text("sort")),
        "transcript" => transcript(&text("id")),
        "ytdlp_update" => ytdlp_update(),
        "auto_update" => {
            let f = paths().data.join("no-autoupdate");
            if msg.get("on").and_then(Value::as_bool).unwrap_or(true) {
                let _ = fs::remove_file(&f);
            } else {
                let _ = fs::write(&f, "1");
            }
            Ok(json!(true))
        }
        "open" => {
            let id = text("id");
            if !valid_id(&id) {
                return Err("Invalid video id".into());
            }
            let mut c = Command::new(if cfg!(windows) { "explorer.exe" } else { "xdg-open" });
            c.arg(format!("https://www.youtube.com/watch?v={id}"));
            c.spawn().map(|_| json!(true)).map_err(|e| e.to_string())
        }
        "update_check" => update_check(),
        "update_install" => update_install(&text("url")),
        "setup_status" => Ok(setup_status()),
        "setup_run" => setup_run(&text("only")),
        "welcome_done" => fs::write(paths().data.join("welcome-done"), "1").map(|_| json!(true)).map_err(|e| e.to_string()),
        "auth_state" => Ok(account_json()),
        "signin" => {
            send(UserEvent::SignIn);
            Ok(json!(true))
        }
        "signout" => {
            send(UserEvent::SignOut);
            Ok(json!(true))
        }
        "dl_list" => Ok(dl_list()),
        "dl_start" => dl_start(&text("id"), msg, msg.get("meta").cloned().unwrap_or(Value::Null)),
        "dl_cancel" => dl_cancel(&text("id")),
        "dl_delete" => dl_delete(&text("id")),
        "dl_clear" => dl_clear(),
        "notify" => notify(&text("title"), &text("body")),
        "startup_get" => Ok(json!(startup_get())),
        "startup_set" => startup_set(msg.get("on").and_then(Value::as_bool).unwrap_or(false)),
        "export_save" => export_save(&text("text")),
        "import_pick" => import_pick(),
        "take_import" => Ok(take_import()),
        "portable_state" => Ok(json!({ "on": portable_marker().exists(), "dir": exe_dir().join("YTlite-data").to_string_lossy() })),
        "portable_enable" => portable_enable(&text("backup")),
        "portable_disable" => portable_disable(),
        "restart" => {
            thread::spawn(|| {
                thread::sleep(Duration::from_millis(300));
                restart_app();
            });
            Ok(json!(true))
        }
        "set_tray" => {
            let on = msg.get("on").and_then(Value::as_bool).unwrap_or(false);
            let _ = fs::remove_file(paths().data.join("tray-on"));
            if on {
                let _ = fs::write(paths().data.join("tray-on"), "1");
            }
            send(UserEvent::Tray(on));
            Ok(json!(on))
        }
        "tray_get" => Ok(json!(flag("tray-on"))),
        "disk" => {
            let (free, total) = disk_free(&paths().dl);
            Ok(json!({ "free": free, "total": total }))
        }
        "open_folder" => {
            let p = &paths().dl;
            let _ = fs::create_dir_all(p);
            Command::new(if cfg!(windows) { "explorer.exe" } else { "xdg-open" })
                .arg(p)
                .spawn()
                .map(|_| json!(true))
                .map_err(|e| e.to_string())
        }
        "about" => {
            let mut c = Command::new(tool_path("yt-dlp"));
            c.arg("--version");
            no_window(&mut c);
            let ytdlp = c.output().ok().map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).filter(|v| !v.is_empty());
            Ok(json!({ "app": env!("CARGO_PKG_VERSION"), "ytdlp": ytdlp, "ffmpeg": ffmpeg_available(), "data": paths().data.to_string_lossy(),
                "autoupdate": !paths().data.join("no-autoupdate").exists() }))
        }
        _ => Err(format!("Unknown command: {cmd}")),
    }
}

// ------------------------------------------------------------ app extras ----

const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";

fn exe_dir() -> PathBuf {
    std::env::current_exe().ok().and_then(|p| p.parent().map(PathBuf::from)).unwrap_or_default()
}
fn portable_marker() -> PathBuf {
    exe_dir().join("portable")
}
fn flag(name: &str) -> bool {
    paths().data.join(name).exists()
}

/// Toasts need an AppUserModelID; registering one gives them the YTlite name and icon instead of PowerShell's.
fn ensure_aumid() {
    let icon = paths().data.join("toast-icon.png");
    if !icon.is_file() {
        let _ = fs::write(&icon, include_bytes!("../assets/icon256.png"));
    }
    let key = r"HKCU\Software\Classes\AppUserModelId\YTlite";
    for (n, v) in [("DisplayName", "YTlite".to_string()), ("IconUri", icon.to_string_lossy().to_string())] {
        let mut c = Command::new("reg");
        c.args(["add", key, "/v", n, "/t", "REG_SZ", "/d", &v, "/f"]);
        no_window(&mut c);
        let _ = c.output();
    }
}

fn notify(title: &str, body: &str) -> Result<Value, String> {
    ensure_aumid();
    let script = "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null; \
        $x = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02); \
        $t = $x.GetElementsByTagName('text'); $t.Item(0).AppendChild($x.CreateTextNode($env:YT_T)) | Out-Null; $t.Item(1).AppendChild($x.CreateTextNode($env:YT_B)) | Out-Null; \
        [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('YTlite').Show([Windows.UI.Notifications.ToastNotification]::new($x))";
    let mut c = Command::new("powershell.exe");
    c.args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script]).env("YT_T", title).env("YT_B", body);
    no_window(&mut c);
    c.spawn().map(|_| json!(true)).map_err(|e| e.to_string())
}

fn startup_get() -> bool {
    let mut c = Command::new("reg");
    c.args(["query", RUN_KEY, "/v", "YTlite"]);
    no_window(&mut c);
    c.output().map(|o| o.status.success()).unwrap_or(false)
}
fn startup_set(on: bool) -> Result<Value, String> {
    let mut c = Command::new("reg");
    if on {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        c.args(["add", RUN_KEY, "/v", "YTlite", "/t", "REG_SZ", "/d", &format!("\"{}\" --startup", exe.display()), "/f"]);
    } else {
        c.args(["delete", RUN_KEY, "/v", "YTlite", "/f"]);
    }
    no_window(&mut c);
    c.output().map(|_| json!(startup_get())).map_err(|e| e.to_string())
}

/// Windows file dialogs through PowerShell (the same trick the installer uses for its folder chooser).
fn file_dialog(save: bool, name: &str) -> Option<String> {
    let body = if save {
        "$d=New-Object System.Windows.Forms.SaveFileDialog; $d.FileName=$env:YT_N; $d.Filter='YTlite backup (*.json)|*.json'; $d.DefaultExt='json'"
    } else {
        "$d=New-Object System.Windows.Forms.OpenFileDialog; $d.Filter='YTlite backup or YouTube Takeout (*.json;*.csv)|*.json;*.csv|All files|*.*'"
    };
    let script = format!("Add-Type -AssemblyName System.Windows.Forms; {body}; $o=New-Object System.Windows.Forms.Form -Property @{{TopMost=$true}}; if($d.ShowDialog($o) -eq 'OK'){{ $d.FileName }}");
    let mut c = Command::new("powershell.exe");
    c.args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &script]).env("YT_N", name);
    no_window(&mut c);
    let out = String::from_utf8_lossy(&c.output().ok()?.stdout).trim().to_string();
    (!out.is_empty()).then_some(out)
}
fn export_save(text: &str) -> Result<Value, String> {
    let Some(path) = file_dialog(true, "YTlite-backup.json") else { return Ok(Value::Null) };
    fs::write(&path, text).map_err(|e| e.to_string())?;
    Ok(json!(path))
}
fn import_pick() -> Result<Value, String> {
    let Some(path) = file_dialog(false, "") else { return Ok(Value::Null) };
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.len() > 40 * 1024 * 1024 {
        return Err("That file is too large to be a backup.".into());
    }
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    let name = std::path::Path::new(&path).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    Ok(json!({ "name": name, "text": String::from_utf8_lossy(&bytes).trim_start_matches('\u{feff}') }))
}

/// Start a fresh copy of this program a moment from now (so this one has time to release its files), then quit.
fn restart_app() -> ! {
    use std::os::windows::process::CommandExt;
    if let Ok(exe) = std::env::current_exe() {
        let _ = Command::new("cmd.exe").raw_arg(format!("/d /c ping -n 3 127.0.0.1 >nul & start \"\" \"{}\"", exe.display())).creation_flags(0x0800_0000 | 0x0000_0200).spawn();
    }
    std::process::exit(0)
}

fn portable_enable(backup: &str) -> Result<Value, String> {
    let target = exe_dir().join("YTlite-data");
    fs::create_dir_all(&target).map_err(|e| format!("Can't write next to the app: {e}"))?;
    let mut c = Command::new("robocopy");
    c.arg(&paths().data).arg(&target).args(["/E", "/XD", "webview", "tmp", "/NFL", "/NDL", "/NJH", "/NJS", "/NP", "/R:1", "/W:1"]);
    no_window(&mut c);
    let code = c.status().map_err(|e| e.to_string())?.code().unwrap_or(16);
    if code >= 8 {
        return Err("Copying your data failed.".into());
    }
    fs::write(target.join("import.json"), backup).map_err(|e| e.to_string())?;
    fs::write(portable_marker(), "YTlite keeps its data in YTlite-data next to this file. Delete this file to go back.").map_err(|e| e.to_string())?;
    thread::spawn(|| {
        thread::sleep(Duration::from_millis(600));
        restart_app();
    });
    Ok(json!(true))
}
fn portable_disable() -> Result<Value, String> {
    fs::remove_file(portable_marker()).map_err(|e| e.to_string())?;
    thread::spawn(|| {
        thread::sleep(Duration::from_millis(600));
        restart_app();
    });
    Ok(json!(true))
}
fn take_import() -> Value {
    let f = paths().data.join("import.json");
    let t = fs::read_to_string(&f).ok();
    if t.is_some() {
        let _ = fs::remove_file(&f);
    }
    t.map(Value::from).unwrap_or(Value::Null)
}

// ------------------------------------------------------------------ main ----

fn selftest(q: &str) {
    println!("yt-dlp: {}", tool_path("yt-dlp").display());
    let r = search(q, 0, 3, &Value::Null).expect("search failed");
    let first = &r["items"][0];
    println!("search -> {} items; first: {} ({})", r["items"].as_array().map_or(0, Vec::len), first["title"], first["id"]);
    let i = info(first["id"].as_str().unwrap()).expect("info failed");
    println!(
        "info -> {} | heights: {:?} | audio: {} | progressive: {}",
        i["title"],
        i["video"].as_array().unwrap().iter().map(|v| v["h"].as_u64().unwrap()).collect::<Vec<_>>(),
        i["audio"].is_string(),
        i["progressive"].is_object()
    );
}

/// Bind the loopback file server (so the port is known), then freeze the paths.
fn init() {
    let data = std::env::var_os("LOCALAPPDATA")
        .or_else(|| std::env::var_os("XDG_DATA_HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("ytblock");
    // a file called "portable" next to the exe keeps all data beside it instead of in AppData
    let portable = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf())).filter(|d| d.join("portable").is_file()).map(|d| d.join("YTlite-data"));
    let data = std::env::var_os("YTLITE_DATA").map(PathBuf::from).or(portable).unwrap_or(data);
    let dl = data.join("downloads");
    let _ = fs::create_dir_all(&dl);
    let seed = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(1);
    let mix = |x: u128| format!("{:016x}", (x ^ (x >> 29)).wrapping_mul(0x9E37_79B9_7F4A_7C15) as u64);
    let token = format!("{}{}", mix(seed), mix(seed ^ std::process::id() as u128));
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
    let port = listener.local_addr().unwrap().port();
    let _ = PATHS.set(Paths { cookies: data.join("cookies.txt"), account: data.join("account.json"), data, dl, port, token });
    thread::spawn(move || {
        for s in listener.incoming().flatten() {
            thread::spawn(move || {
                let _ = handle_conn(s);
            });
        }
    });
}

fn make_tray() -> Option<tray_icon::TrayIcon> {
    use tray_icon::menu::{Menu, MenuItem, PredefinedMenuItem};
    let menu = Menu::new();
    let (show, pp, next, quit) = (
        MenuItem::with_id("show", "Open YTlite", true, None),
        MenuItem::with_id("pp", "Play / Pause", true, None),
        MenuItem::with_id("next", "Next in queue", true, None),
        MenuItem::with_id("quit", "Quit YTlite", true, None),
    );
    menu.append_items(&[&show, &pp, &next, &PredefinedMenuItem::separator(), &quit]).ok()?;
    let icon = tray_icon::Icon::from_rgba(include_bytes!("../assets/icon64.rgba").to_vec(), 64, 64).ok()?;
    tray_icon::TrayIconBuilder::new().with_menu(Box::new(menu)).with_menu_on_left_click(false).with_tooltip("YTlite").with_icon(icon).build().ok()
}

fn main() -> wry::Result<()> {
    init();
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("--selftest") {
        selftest(args.get(2).map(String::as_str).unwrap_or("rick astley never gonna give you up"));
        return Ok(());
    }
    let p = paths();

    // Keep yt-dlp current (at most once a day, opt-out in Settings) so playback survives YouTube changes.
    thread::spawn(|| {
        let p = paths();
        let stamp = p.data.join("last-update");
        let fresh = fs::metadata(&stamp).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).map_or(false, |e| e < Duration::from_secs(86_400));
        if !p.data.join("no-autoupdate").exists() && !fresh {
            let _ = ytdlp_update();
            let _ = fs::write(&stamp, "1");
        }
    });

    // Remove half-finished downloads left by a previous run.
    if let Ok(rd) = fs::read_dir(&p.dl) {
        let done = downloaded_ids();
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if let Some(id) = n.split('.').next() {
                if valid_id(id) && !done.contains(id) {
                    let _ = fs::remove_file(e.path());
                }
            }
        }
    }

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    *PROXY.lock().unwrap() = Some(proxy.clone());

    let icon = Icon::from_rgba(include_bytes!("../assets/icon64.rgba").to_vec(), 64, 64).ok();
    let window = WindowBuilder::new()
        .with_title("YTlite")
        .with_window_icon(icon.clone())
        .with_decorations(false)
        .with_visible(!(args.iter().any(|a| a == "--startup") && flag("tray-on")))
        .with_inner_size(LogicalSize::new(1360.0, 840.0))
        .with_min_inner_size(LogicalSize::new(820.0, 560.0))
        .build(&event_loop)
        .expect("failed to create window");
    #[cfg(windows)]
    window.set_undecorated_shadow(true);
    let main_id = window.id();
    let win_proxy = proxy.clone();

    let mut context = WebContext::new(Some(p.data.join("webview")));
    let refresh_proxy = proxy.clone();
    let builder = WebViewBuilder::new_with_web_context(&mut context)
        .with_background_color((14, 14, 16, 255))
        .with_autoplay(true)
        .with_custom_protocol("app".into(), |_id, req: Request<Vec<u8>>| {
            let path = req.uri().path();
            match ASSETS.iter().find(|(p, _, _)| *p == path) {
                Some((_, mime, body)) => Response::builder().header(CONTENT_TYPE, *mime).body(Cow::Borrowed(body.as_bytes())).unwrap(),
                None => Response::builder().status(404).body(Cow::Borrowed(&b"not found"[..])).unwrap(),
            }
        })
        .with_url("app://localhost/")
        .with_ipc_handler(move |req: Request<String>| {
            let Ok(msg) = serde_json::from_str::<Value>(req.body()) else { return };
            if msg.get("cmd").and_then(Value::as_str) == Some("win") {
                let _ = win_proxy.send_event(UserEvent::Win(s(&msg, "op")));
                return;
            }
            let id = msg.get("_r").cloned().unwrap_or(Value::Null);
            thread::spawn(move || {
                let reply = match handle(&msg) {
                    Ok(data) => json!({ "id": id, "ok": true, "data": data }),
                    Err(err) => json!({ "id": id, "ok": false, "err": err }),
                };
                send(UserEvent::Script(format!("window.__rx({reply})")));
            });
        })
        .with_on_page_load_handler(move |ev, _| {
            if matches!(ev, PageLoadEvent::Finished) {
                let _ = refresh_proxy.send_event(UserEvent::RefreshCookies);
            }
        })
        .with_navigation_handler(|url| url.starts_with("app://") || url.starts_with("http://app.localhost"))
        .with_new_window_req_handler(|_url, _features| wry::NewWindowResponse::Deny);

    #[cfg(debug_assertions)]
    let builder = builder.with_devtools(true);
    let webview = builder.build(&window)?;

    let mut signin: Option<(tao::window::Window, wry::WebView)> = None;
    let mut tray: Option<tray_icon::TrayIcon> = None;
    {
        let px = proxy.clone();
        let _ = tray_icon::menu::MenuEvent::set_event_handler(Some(std::sync::Arc::new(move |e: tray_icon::menu::MenuEvent| {
            let _ = px.send_event(UserEvent::TrayMenu(e.id.0));
        })));
        let px = proxy.clone();
        tray_icon::TrayIconEvent::set_event_handler(Some(move |e: tray_icon::TrayIconEvent| {
            if let tray_icon::TrayIconEvent::Click { button: tray_icon::MouseButton::Left, button_state: tray_icon::MouseButtonState::Up, .. } = e {
                let _ = px.send_event(UserEvent::TrayShow);
            }
        }));
    }
    if flag("tray-on") {
        send(UserEvent::Tray(true));
    }

    event_loop.run(move |event, target, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::UserEvent(UserEvent::Script(js)) => {
                let _ = webview.evaluate_script(&js);
            }
            Event::UserEvent(UserEvent::SignIn) => {
                if let Some((w, _)) = &signin {
                    w.set_focus();
                } else if let Ok(win) = WindowBuilder::new()
                    .with_title("Sign in to YouTube")
                    .with_window_icon(icon.clone())
                    .with_inner_size(LogicalSize::new(520.0, 740.0))
                    .build(target)
                {
                    let px = proxy.clone();
                    let wv = WebViewBuilder::new_with_web_context(&mut context)
                        .with_url(SIGNIN_URL)
                        .with_initialization_script(SIGNIN_JS)
                        .with_ipc_handler(move |req: Request<String>| {
                            let _ = px.send_event(UserEvent::SigninLanded(req.into_body()));
                        })
                        .with_new_window_req_handler(|_u, _f| wry::NewWindowResponse::Deny)
                        .build(&win);
                    match wv {
                        Ok(wv) => signin = Some((win, wv)),
                        Err(e) => emit(json!({ "type": "auth", "signed": false, "error": e.to_string() })),
                    }
                }
            }
            Event::UserEvent(UserEvent::SigninLanded(body)) => {
                let v: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
                if v.get("logged_in").and_then(Value::as_bool) == Some(true) && harvest_cookies(&webview) {
                    let acct = json!({ "name": s(&v, "name"), "photo": s(&v, "photo"), "handle": s(&v, "handle") });
                    let _ = fs::write(&paths().account, acct.to_string());
                    signin = None; // closes the sign-in window
                    emit(json!({ "type": "auth", "signed": true, "name": s(&v, "name"), "photo": s(&v, "photo"), "handle": s(&v, "handle") }));
                }
            }
            Event::UserEvent(UserEvent::SignOut) => {
                signin = None;
                sign_out_cleanup(&webview);
                emit(json!({ "type": "auth", "signed": false }));
            }
            Event::UserEvent(UserEvent::Win(op)) => match op.as_str() {
                "drag" => {
                    let _ = window.drag_window();
                }
                "min" => window.set_minimized(true),
                "max" => window.set_maximized(!window.is_maximized()),
                // Video fullscreen: also take the whole window fullscreen, so the taskbar is covered.
                "fs-on" => window.set_fullscreen(Some(tao::window::Fullscreen::Borderless(None))),
                "fs-off" => window.set_fullscreen(None),
                "close" => {
                    if tray.is_some() {
                        window.set_visible(false);
                    } else {
                        *control_flow = ControlFlow::Exit;
                    }
                }
                d => {
                    use ResizeDirection::*;
                    let dir = match d {
                        "rz:n" => Some(North),
                        "rz:s" => Some(South),
                        "rz:e" => Some(East),
                        "rz:w" => Some(West),
                        "rz:ne" => Some(NorthEast),
                        "rz:nw" => Some(NorthWest),
                        "rz:se" => Some(SouthEast),
                        "rz:sw" => Some(SouthWest),
                        _ => None,
                    };
                    if let Some(dir) = dir {
                        let _ = window.drag_resize_window(dir);
                    }
                }
            },
            Event::WindowEvent { window_id, event: WindowEvent::Resized(_), .. } if window_id == main_id => {
                emit(json!({ "type": "win", "max": window.is_maximized() }));
            }
            Event::UserEvent(UserEvent::Tray(on)) => {
                if on && tray.is_none() {
                    tray = make_tray();
                } else if !on {
                    tray = None;
                    window.set_visible(true);
                }
            }
            Event::UserEvent(UserEvent::TrayShow) => {
                window.set_visible(true);
                window.set_minimized(false);
                window.set_focus();
            }
            Event::UserEvent(UserEvent::TrayMenu(id)) => match id.as_str() {
                "show" => {
                    window.set_visible(true);
                    window.set_minimized(false);
                    window.set_focus();
                }
                "quit" => *control_flow = ControlFlow::Exit,
                op => emit(json!({ "type": "tray", "op": op })),
            },
            Event::UserEvent(UserEvent::RefreshCookies) => {
                if signed_in() {
                    harvest_cookies(&webview);
                }
            }
            Event::WindowEvent { window_id, event: WindowEvent::CloseRequested, .. } => {
                if window_id == main_id {
                    if tray.is_some() {
                        window.set_visible(false);
                    } else {
                        *control_flow = ControlFlow::Exit;
                    }
                } else if signin.as_ref().map_or(false, |(w, _)| w.id() == window_id) {
                    signin = None;
                }
            }
            _ => {}
        }
    });
}
