#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
// YTlite Setup. One program that installs, updates and removes YTlite. The app itself is packed inside it.
//   YTlite-Setup.exe            installs (or updates an existing install) with a window
//   YTlite-Setup.exe --update   started by the app to update itself: no questions, relaunches YTlite at the end
//   YTlite-Setup.exe /S         silent install, no window
//   Uninstall.exe --uninstall   (the same program, copied next to the app) removes YTlite
use std::{
    fs,
    io::Write,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

use serde_json::{json, Value};
use tao::{
    dpi::{LogicalPosition, LogicalSize},
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy},
    window::{Icon, WindowBuilder},
};
use wry::{
    http::{header::CONTENT_TYPE, Request, Response},
    WebViewBuilder,
};

static PAYLOAD: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/payload.exe"));
const VERSION: &str = env!("CARGO_PKG_VERSION");
const NO_WINDOW: u32 = 0x0800_0000;
const DETACHED: u32 = 0x0000_0008 | 0x0000_0200;
const UNINSTALL_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\YTlite";
const HTML: &str = include_str!("../ui/index.html");

enum Ev {
    Script(String),
    Win(String),
}
static PROXY: Mutex<Option<EventLoopProxy<Ev>>> = Mutex::new(None);
fn send(e: Ev) {
    if let Some(p) = PROXY.lock().unwrap().as_ref() {
        let _ = p.send_event(e);
    }
}
fn emit(v: Value) {
    send(Ev::Script(format!("window.__ev({v})")));
}

fn sh(program: &str, args: &[&str]) -> Option<std::process::Output> {
    Command::new(program).args(args).creation_flags(NO_WINDOW).output().ok()
}
fn ps(script: &str) -> Option<String> {
    let o = sh("powershell.exe", &["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script])?;
    Some(String::from_utf8_lossy(&o.stdout).trim().to_string())
}
fn q(s: &str) -> String {
    s.replace('\'', "''")
}

fn default_dir() -> PathBuf {
    let base = std::env::var("SETUP_TEST_BASE").or_else(|_| std::env::var("LOCALAPPDATA")).unwrap_or_default();
    PathBuf::from(base).join("Programs").join("YTlite")
}
fn reg_value(name: &str) -> Option<String> {
    let o = sh("reg", &["query", UNINSTALL_KEY, "/v", name])?;
    if !o.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&o.stdout).to_string();
    let line = text.lines().find(|l| l.contains("REG_SZ"))?;
    let v = line.split("REG_SZ").nth(1)?.trim().to_string();
    (!v.is_empty()).then_some(v)
}
fn existing() -> Option<PathBuf> {
    if std::env::var_os("SETUP_TEST_BASE").is_some() && reg_value("InstallLocation").is_none() {
        let d = default_dir();
        return d.join("ytlite.exe").is_file().then_some(d);
    }
    reg_value("InstallLocation").map(PathBuf::from).filter(|p| p.join("ytlite.exe").is_file())
}
fn start_menu_link() -> PathBuf {
    PathBuf::from(std::env::var("APPDATA").unwrap_or_default()).join(r"Microsoft\Windows\Start Menu\Programs\YTlite.lnk")
}
fn desktop_link() -> PathBuf {
    PathBuf::from(std::env::var("USERPROFILE").unwrap_or_default()).join(r"Desktop\YTlite.lnk")
}
fn data_dir() -> PathBuf {
    PathBuf::from(std::env::var("LOCALAPPDATA").unwrap_or_default()).join("ytblock")
}

fn progress(p: f64) {
    emit(json!({ "type": "progress", "pct": p }));
}

fn make_shortcut(link: &Path, exe: &Path, dir: &Path) {
    if let Some(parent) = link.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let script = format!(
        "$s=New-Object -ComObject WScript.Shell; $l=$s.CreateShortcut('{}'); $l.TargetPath='{}'; $l.WorkingDirectory='{}'; $l.IconLocation='{},0'; $l.Description='YTlite'; $l.Save()",
        q(&link.to_string_lossy()),
        q(&exe.to_string_lossy()),
        q(&dir.to_string_lossy()),
        q(&exe.to_string_lossy())
    );
    let _ = ps(&script);
}

fn pause(ms: u64, quiet: bool) {
    if !quiet {
        thread::sleep(Duration::from_millis(ms));
    }
}

fn do_install(dir: &Path, desktop: bool, quiet: bool) -> Result<(), String> {
    if PAYLOAD.is_empty() {
        return Err("This setup was built without YTlite inside it.".into());
    }
    progress(0.02);
    let _ = sh("taskkill", &["/F", "/IM", "ytlite.exe"]); // an older copy that is still running
    pause(600, quiet);
    fs::create_dir_all(dir).map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    let target = dir.join("ytlite.exe");
    let tmp = dir.join("ytlite.exe.new");
    // copy the program in chunks so the progress is real
    {
        let mut f = fs::File::create(&tmp).map_err(|e| e.to_string())?;
        let total = PAYLOAD.len();
        let mut done = 0;
        for chunk in PAYLOAD.chunks(256 * 1024) {
            f.write_all(chunk).map_err(|e| e.to_string())?;
            done += chunk.len();
            progress(0.06 + 0.66 * (done as f64 / total as f64));
            pause(14, quiet);
        }
        f.flush().map_err(|e| e.to_string())?;
    }
    // the old file may still be locked for a moment after the app closed
    let t0 = Instant::now();
    loop {
        let _ = fs::remove_file(&target);
        match fs::rename(&tmp, &target) {
            Ok(()) => break,
            Err(e) if t0.elapsed() > Duration::from_secs(20) => return Err(format!("Couldn't replace the old version ({e}). Close YTlite and try again.")),
            Err(_) => thread::sleep(Duration::from_millis(400)),
        }
    }
    progress(0.76);
    // the uninstaller is this same program
    if let Ok(me) = std::env::current_exe() {
        let un = dir.join("Uninstall.exe");
        if me != un {
            let _ = fs::copy(&me, &un);
        }
    }
    pause(400, quiet);
    progress(0.84);
    make_shortcut(&start_menu_link(), &target, dir);
    if desktop {
        make_shortcut(&desktop_link(), &target, dir);
    }
    pause(400, quiet);
    progress(0.93);
    let dirs = dir.to_string_lossy().to_string();
    let un = format!("\"{}\" --uninstall", dir.join("Uninstall.exe").display());
    let ico = target.to_string_lossy().to_string();
    for (n, v) in [
        ("DisplayName", "YTlite"),
        ("DisplayVersion", VERSION),
        ("Publisher", "imnotfisy"),
        ("InstallLocation", dirs.as_str()),
        ("DisplayIcon", ico.as_str()),
        ("UninstallString", un.as_str()),
    ] {
        let _ = sh("reg", &["add", UNINSTALL_KEY, "/v", n, "/t", "REG_SZ", "/d", v, "/f"]);
    }
    let _ = sh("reg", &["add", UNINSTALL_KEY, "/v", "NoModify", "/t", "REG_DWORD", "/d", "1", "/f"]);
    pause(350, quiet);
    progress(1.0);
    Ok(())
}

fn do_uninstall(delete_data: bool) -> Result<(), String> {
    let dir = existing().or_else(|| std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf))).ok_or("Couldn't find YTlite")?;
    progress(0.05);
    let _ = sh("taskkill", &["/F", "/IM", "ytlite.exe"]);
    thread::sleep(Duration::from_millis(700));
    progress(0.3);
    let _ = fs::remove_file(start_menu_link());
    let _ = fs::remove_file(desktop_link());
    thread::sleep(Duration::from_millis(450));
    progress(0.55);
    let _ = sh("reg", &["delete", UNINSTALL_KEY, "/f"]);
    thread::sleep(Duration::from_millis(450));
    progress(0.75);
    if delete_data {
        let _ = fs::remove_dir_all(data_dir());
    }
    thread::sleep(Duration::from_millis(500));
    // everything except this running program can go right now
    let me = std::env::current_exe().ok();
    if let Ok(rd) = fs::read_dir(&dir) {
        for e in rd.flatten() {
            let p = e.path();
            if Some(&p) == me.as_ref() { continue; }
            if p.is_dir() { let _ = fs::remove_dir_all(&p); } else { let _ = fs::remove_file(&p); }
        }
    }
    // this program is inside the folder it removes, so a helper deletes the folder once this one has closed
    // (it retries for a while, because this window is still open when it starts)
    let d = dir.display();
    let cmd = format!("for /l %i in (1,1,120) do (rmdir /s /q \"{d}\" 2>nul & if not exist \"{d}\" exit & ping -n 2 127.0.0.1 >nul)");
    // BREAKAWAY keeps the helper alive if this window was started inside a job object (some launchers do that); without it as a fallback
    let spawn = |flags: u32| Command::new("cmd.exe").raw_arg(format!("/d /c {cmd}")).creation_flags(flags).spawn();
    if spawn(NO_WINDOW | 0x0000_0200 | 0x0100_0000).is_err() {
        let _ = spawn(NO_WINDOW | 0x0000_0200);
    }
    progress(1.0);
    Ok(())
}

fn launch(dir: &Path) {
    let exe = dir.join("ytlite.exe");
    if exe.is_file() {
        let _ = Command::new(exe).current_dir(dir).creation_flags(DETACHED).spawn();
    }
}

fn s(v: &Value, k: &str) -> String {
    v.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}

fn mode() -> &'static str {
    let a: Vec<String> = std::env::args().skip(1).collect();
    if a.iter().any(|x| x == "--uninstall") {
        "uninstall"
    } else if a.iter().any(|x| x == "--update") {
        "update"
    } else {
        "install"
    }
}

fn handle(msg: &Value) -> Result<Value, String> {
    match s(msg, "cmd").as_str() {
        "info" => {
            let ex = existing();
            Ok(json!({
                "version": VERSION, "mode": mode(), "existing": ex.as_ref().map(|p| p.to_string_lossy().to_string()),
                "dir": ex.clone().unwrap_or_else(default_dir).to_string_lossy(), "size": PAYLOAD.len(),
            }))
        }
        "choose_dir" => {
            let out = ps("Add-Type -AssemblyName System.Windows.Forms; $f=New-Object System.Windows.Forms.FolderBrowserDialog; $f.Description='Where should YTlite go?'; $o=New-Object System.Windows.Forms.Form -Property @{TopMost=$true}; if($f.ShowDialog($o) -eq 'OK'){ $f.SelectedPath }");
            Ok(json!(out.filter(|p| !p.is_empty())))
        }
        "install" => {
            let ex = existing();
            let dir = ex.clone().unwrap_or_else(|| PathBuf::from(s(msg, "dir")));
            let desktop = msg.get("desktop").and_then(Value::as_bool).unwrap_or(false);
            thread::spawn(move || match do_install(&dir, desktop, false) {
                Ok(()) => emit(json!({ "type": "done", "ok": true, "dir": dir.to_string_lossy() })),
                Err(e) => emit(json!({ "type": "done", "ok": false, "error": e })),
            });
            Ok(json!(true))
        }
        "uninstall" => {
            let del = msg.get("deleteData").and_then(Value::as_bool).unwrap_or(false);
            thread::spawn(move || match do_uninstall(del) {
                Ok(()) => emit(json!({ "type": "done", "ok": true })),
                Err(e) => emit(json!({ "type": "done", "ok": false, "error": e })),
            });
            Ok(json!(true))
        }
        "launch" => {
            launch(Path::new(&s(msg, "dir")));
            Ok(json!(true))
        }
        c => Err(format!("Unknown command: {c}")),
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    // silent install (no window)
    if args.iter().any(|a| a.eq_ignore_ascii_case("/S")) {
        let dir = args.iter().find_map(|a| a.strip_prefix("/D=")).map(PathBuf::from).or_else(existing).unwrap_or_else(default_dir);
        let code = match do_install(&dir, false, true) {
            Ok(()) => {
                launch(&dir);
                0
            }
            Err(_) => 1,
        };
        std::process::exit(code);
    }

    let event_loop = EventLoopBuilder::<Ev>::with_user_event().build();
    *PROXY.lock().unwrap() = Some(event_loop.create_proxy());
    let icon = Icon::from_rgba(include_bytes!("../assets/icon64.rgba").to_vec(), 64, 64).ok();
    let window = WindowBuilder::new()
        .with_title(if mode() == "uninstall" { "YTlite Uninstall" } else { "YTlite Setup" })
        .with_inner_size(LogicalSize::new(900.0, 600.0))
        .with_resizable(false)
        .with_maximizable(false)
        .with_decorations(false)
        .with_transparent(true)
        .with_window_icon(icon)
        .build(&event_loop)
        .expect("window");
    if let Some(m) = window.current_monitor() {
        let sf = m.scale_factor();
        let ms = m.size().to_logical::<f64>(sf);
        let mp = m.position().to_logical::<f64>(sf);
        let ws = window.outer_size().to_logical::<f64>(window.scale_factor());
        window.set_outer_position(LogicalPosition::new(mp.x + (ms.width - ws.width) / 2.0, mp.y + (ms.height - ws.height) / 2.0));
    }

    let mut context = wry::WebContext::new(Some(std::env::temp_dir().join(format!("YTliteSetup-{}", std::process::id()))));
    let wv = WebViewBuilder::new_with_web_context(&mut context)
        .with_transparent(true)
        .with_background_color((0, 0, 0, 0))
        .with_custom_protocol("app".into(), |_id, _req: Request<Vec<u8>>| Response::builder().header(CONTENT_TYPE, "text/html; charset=utf-8").body(std::borrow::Cow::Borrowed(HTML.as_bytes())).unwrap())
        .with_url("app://localhost/")
        .with_ipc_handler(|req: Request<String>| {
            let Ok(msg) = serde_json::from_str::<Value>(req.body()) else { return };
            if s(&msg, "cmd") == "win" {
                send(Ev::Win(s(&msg, "op")));
                return;
            }
            let id = msg.get("_r").cloned().unwrap_or(Value::Null);
            thread::spawn(move || {
                let reply = match handle(&msg) {
                    Ok(d) => json!({ "id": id, "ok": true, "data": d }),
                    Err(e) => json!({ "id": id, "ok": false, "err": e }),
                };
                send(Ev::Script(format!("window.__rx({reply})")));
            });
        })
        .with_navigation_handler(|u| u.starts_with("app://") || u.starts_with("http://app.localhost"))
        .build(&window)
        .expect("webview");

    event_loop.run(move |event, _t, flow| {
        *flow = ControlFlow::Wait;
        match event {
            Event::UserEvent(Ev::Script(js)) => {
                let _ = wv.evaluate_script(&js);
            }
            Event::UserEvent(Ev::Win(op)) => match op.as_str() {
                "drag" => {
                    let _ = window.drag_window();
                }
                "min" => window.set_minimized(true),
                "close" => *flow = ControlFlow::Exit,
                _ => {}
            },
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => *flow = ControlFlow::Exit,
            _ => {}
        }
    });
}
