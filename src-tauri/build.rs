fn main() {
    println!("cargo:rerun-if-env-changed=NOVA_PERSONAL_WALLPAPERS");
    if let Some(dir) = std::env::var_os("NOVA_PERSONAL_WALLPAPERS") {
        println!("cargo:rerun-if-changed={}", std::path::Path::new(&dir).display());
    }
    println!("cargo:rerun-if-changed=icons/icon.ico");
    for input in [
        "../model-parts",
        "../scripts/games-package.mjs",
        "../src/renderer",
        "../package.json",
    ] {
        println!("cargo:rerun-if-changed={input}");
    }
    assert!(std::process::Command::new("node")
        .arg("../scripts/games-package.mjs")
        .status()
        .expect("Node.js is required to build the frontend")
        .success());
    tauri_build::build()
}
