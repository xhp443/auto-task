fn main() {
    let attributes = tauri_build::Attributes::new();

    #[cfg(windows)]
    let attributes = {
        if std::env::var("PROFILE").unwrap_or_default() == "release" {
            const MANIFEST: &str = include_str!("app.manifest");

            attributes
                .windows_attributes(tauri_build::WindowsAttributes::new().app_manifest(MANIFEST))
        } else {
            attributes
        }
    };

    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}
