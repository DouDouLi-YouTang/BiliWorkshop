use std::path::PathBuf;

fn main() {
    // Rebuild when the embedded runtime bundles change.
    let manifest_dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    if let Some(repo_root) = manifest_dir.parent().and_then(|p| p.parent()).and_then(|p| p.parent()) {
        println!("cargo:rerun-if-changed={}", repo_root.join("packages/host/dist/index.js").display());
        println!("cargo:rerun-if-changed={}", repo_root.join("packages/preload/dist/index.js").display());
        println!("cargo:rerun-if-changed={}", repo_root.join("packages/preload/dist/ui-runtime.js").display());
    }
    tauri_build::build();
}
