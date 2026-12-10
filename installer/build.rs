use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-changed=assets/icon.ico");
    println!("cargo:rerun-if-changed=app.rc");
    println!("cargo:rerun-if-env-changed=YTLITE_PAYLOAD");
    #[cfg(windows)]
    {
        let _ = embed_resource::compile("app.rc", embed_resource::NONE);
    }
    // The program to install is packed inside this setup.
    let out = PathBuf::from(env::var("OUT_DIR").unwrap()).join("payload.exe");
    match env::var("YTLITE_PAYLOAD").ok().and_then(|p| fs::read(&p).ok()) {
        Some(bytes) => fs::write(&out, bytes).unwrap(),
        None => fs::write(&out, b"").unwrap(),
    }
}
