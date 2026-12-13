use tauri::{LogicalPosition, LogicalSize};
use tauri_plugin_updater::UpdaterExt;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use tauri::webview::{DownloadEvent, WebviewWindowBuilder};

const MAX_DOCUMENT_BYTES: usize = 64 * 1024 * 1024;

const MAX_MESSAGING_URL_CHARS: usize = 12_000;

/// Keep the native opener narrow: no arbitrary URLs, local files, shell paths,
/// redirects, extra parameters or unapproved recipients. Never log a URL,
/// because it can contain a one-use licence code or temporary password.
fn valid_messaging_target(candidate: &str) -> bool {
    if candidate.is_empty() || candidate.len() > MAX_MESSAGING_URL_CHARS { return false; }
    let Ok(url) = tauri::Url::parse(candidate) else { return false; };
    if url.fragment().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some() { return false; }
    let only_message_query = |expected: &str| {
        let mut parameters = url.query_pairs();
        match (parameters.next(), parameters.next()) {
            (Some((key, value)), None) =>
                key == expected && !value.trim().is_empty() && value.len() <= 8_000,
            _ => false,
        }
    };
    let phone_is_valid = |value: &str| {
        let digits = value.strip_prefix('+').unwrap_or(value);
        (8..=15).contains(&digits.len())
            && digits.bytes().all(|digit| digit.is_ascii_digit())
    };
    match url.scheme() {
        "https" => url.host_str() == Some("wa.me")
            && !url.path().trim_start_matches('/').starts_with('0')
            && phone_is_valid(url.path().trim_start_matches('/'))
            && url.path().matches('/').count() == 1
            && only_message_query("text"),
        "sms" => url.host_str().is_none()
            && phone_is_valid(&url.path().replace("%2B", "+").replace("%2b", "+"))
            && only_message_query("body"),
        _ => false,
    }
}

fn trusted_messaging_source(window: &tauri::WebviewWindow) -> bool {
    if window.label() != "main" { return false; }
    let Ok(url) = window.url() else { return false; };
    url.scheme() == "https"
        && url.host_str() == Some("app.edusentia.com")
        && url.path().starts_with("/")
}

/// This command runs only from the approved remotely hosted Edusentia window.
/// The operating system, not the embedded WebView2 instance, opens the draft.
/// No message is sent automatically; WhatsApp/SMS may need a desktop handler.
const OFFICIAL_BROWSER_WORKSPACE: &str = "https://app.edusentia.com/";

/// This is NOT a session transfer. The user authenticates normally in their
/// own browser when WebView2 cannot obtain a real Cloudflare Turnstile token.
/// No credentials or one-time codes are included in the URL.

/// A stable, EXE-owned browser profile is essential: Chromium's --app mode
/// alone still uses the user's ordinary Chrome/Edge cookies and sessions.
/// The profile persists across installer upgrades, belongs to the current
/// Windows account, and never overlaps either browser's default profile.
fn isolated_browser_profile_dir(
    local_app_data: &std::path::Path,
    engine: &str,
) -> Option<std::path::PathBuf> {
    if !local_app_data.is_absolute() { return None; }
    let engine = match engine {
        "Chrome" => "Chrome",
        "Edge" => "Edge",
        _ => return None,
    };
    Some(local_app_data.join("Nana K IT Solutions Consult")
        .join("Edusentia Enterprise Neon Edition")
        .join("IsolatedBrowserProfiles")
        .join(engine))
}

/// Windows release entry point. Turnstile is verified through standard
/// Chrome/Edge, but the EXE NEVER shares Chrome/Edge's ordinary user-data-dir.
/// A system administrator in a normal browser therefore cannot overwrite the
/// class teacher's EXE session cookie, regardless of school or role.
/// Each Windows account has its own isolated, persistent native-app profile.
#[cfg(target_os = "windows")]
pub fn launch_supported_windows_client() -> bool {
    use std::{env, path::PathBuf, process::Command};

    let Some(local_app_data) = env::var_os("LOCALAPPDATA").map(PathBuf::from) else {
        eprintln!("edusentia_isolated_browser_profile_unavailable");
        return false;
    };

    let mut browser_paths: Vec<(PathBuf, &'static str)> = Vec::new();
    // Use only established installation directories. Never search PATH,
    // invoke a shell, or take a URL or profile path from an untrusted page.
    for env_name in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(root) = env::var_os(env_name) {
            browser_paths.push((PathBuf::from(root).join("Google").join("Chrome")
                .join("Application").join("chrome.exe"), "Chrome"));
        }
    }
    if let Some(root) = env::var_os("LOCALAPPDATA") {
        browser_paths.push((PathBuf::from(root).join("Google").join("Chrome")
            .join("Application").join("chrome.exe"), "Chrome"));
    }
    for env_name in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(root) = env::var_os(env_name) {
            browser_paths.push((PathBuf::from(root).join("Microsoft").join("Edge")
                .join("Application").join("msedge.exe"), "Edge"));
        }
    }
    // Per-user Edge installations exist on some managed school laptops.
    if let Some(root) = env::var_os("LOCALAPPDATA") {
        browser_paths.push((PathBuf::from(root).join("Microsoft").join("Edge")
            .join("Application").join("msedge.exe"), "Edge"));
    }

    for (browser, engine) in browser_paths {
        if !browser.is_file() { continue; }
        let Some(profile) = isolated_browser_profile_dir(&local_app_data, engine) else {
            return false;
        };
        // Failure to create the dedicated directory is a security failure,
        // NOT permission to start the browser with a shared default profile.
        if std::fs::create_dir_all(&profile).is_err() {
            eprintln!("edusentia_isolated_browser_profile_unavailable");
            return false;
        }
        // Never pass a profile name alone. --user-data-dir is required to
        // separate cookies, local storage, service workers and auth state.
        let launched = Command::new(&browser)
            .arg(format!("--user-data-dir={}", profile.display()))
            .arg("--no-first-run")
            .arg("--no-default-browser-check")
            .arg(format!("--app={OFFICIAL_BROWSER_WORKSPACE}"))
            .spawn();
        if launched.is_ok() { return true; }
    }

    // Do NOT open the EXE in the Windows default browser without the dedicated
    // profile, because doing so would reproduce the cross-role login takeover.
    // main.rs falls back to the independent native WebView2 profile instead.
    eprintln!("edusentia_isolated_supported_browser_unavailable");
    false
}

#[cfg(not(target_os = "windows"))]
pub fn launch_supported_windows_client() -> bool { false }

#[tauri::command]
async fn open_secure_browser_workspace(window: tauri::WebviewWindow) -> Result<(), String> {
    if !trusted_messaging_source(&window) {
        return Err("The Edusentia application origin is not permitted.".into());
    }
    if launch_supported_windows_client() { return Ok(()); }
    Err("An isolated Edusentia desktop browser profile is required. Install Chrome or Edge and ensure the Windows application-data directory is writable. The app will not open in a shared browser profile.".into())
}

#[tauri::command]
async fn open_messaging_link(window: tauri::WebviewWindow, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    if !trusted_messaging_source(&window) || !valid_messaging_target(&url) {
        return Err("The messaging link or application origin is not permitted.".into());
    }
    window.opener()
        .open_url(url, None::<&str>)
        .map_err(|_| "Windows has no available application for this messaging link. Use Copy message or open the link in a browser.".into())
}

fn open_messaging_target_from_webview(target: &str) {
    if !valid_messaging_target(target) { return; }
    let destination = target.to_string();
    // Avoid blocking WebView2's synchronous navigation/window events.
    std::thread::spawn(move || {
        if tauri_plugin_opener::open_url(&destination, None::<&str>).is_err() {
            // Never include the destination: the query may contain secrets.
            eprintln!("edusentia_messaging_handler_unavailable");
        }
    });
}



#[derive(Serialize)]
struct SavedDocument {
    filename: String,
    path: String,
}

fn clean_document_name(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .filter(|ch| !ch.is_control())
        .map(|ch| if "\\\\/:*?\"<>|".contains(ch) { '_' } else { ch })
        .take(140)
        .collect();
    let cleaned = cleaned.trim().trim_start_matches('.');
    if cleaned.is_empty() { "document".to_string() } else { cleaned.to_string() }
}

/// The document is saved only to a destination actively selected by the user.
/// This command cannot read arbitrary local files and exposes no filesystem API.
#[tauri::command]
async fn save_document(
    window: tauri::WebviewWindow,
    filename: String,
    mime_type: String,
    data_base64: String,
) -> Result<SavedDocument, String> {
    let _mime_type = mime_type; // Content type is carried by the filename in the system picker.
    if data_base64.len() > (MAX_DOCUMENT_BYTES * 4 / 3) + 8 {
        return Err("Document exceeds the 64 MB native export limit.".into());
    }
    let document = STANDARD
        .decode(data_base64.as_bytes())
        .map_err(|_| "The generated document is not valid base64 data.")?;
    if document.is_empty() || document.len() > MAX_DOCUMENT_BYTES {
        return Err("Document is empty or exceeds the 64 MB native export limit.".into());
    }
    let proposed = clean_document_name(&filename);
    let selected = rfd::AsyncFileDialog::new()
        // Keep the dialog on top of its Windows WebView2 application, rather
        // than creating an unowned picker that can hide behind other windows.
        .set_parent(&window)
        .set_title("Save Edusentia document")
        .set_file_name(&proposed)
        .save_file()
        .await
        .ok_or("Save cancelled.")?;
    let destination = selected.path().to_path_buf();
    tauri::async_runtime::spawn_blocking({
        let destination = destination.clone();
        move || std::fs::write(destination, document)
    })
    .await
    .map_err(|_| "The native document writer did not complete.")?
    .map_err(|_| "Unable to write the document at the selected destination.")?;
    Ok(SavedDocument {
        filename: destination
            .file_name()
            .and_then(|v| v.to_str())
            .unwrap_or(&proposed)
            .to_string(),
        path: destination.to_string_lossy().into_owned(),
    })
}


const PREFERRED_DESKTOP_ZOOM: f64 = 0.67;
const MIN_SAFE_ZOOM: f64 = 0.55;
const TARGET_CONTENT_WIDTH: f64 = 1280.0;
const TARGET_CONTENT_HEIGHT: f64 = 760.0;

fn workspace_zoom_factor(window_width: f64, window_height: f64) -> f64 {
    if window_width <= 0.0 || window_height <= 0.0 {
        return PREFERRED_DESKTOP_ZOOM;
    }

    // 67% is the Edusentia Windows desktop baseline. Only compact work areas
    // zoom farther out when necessary so the application retains a useful
    // desktop-sized CSS viewport instead of introducing avoidable scrolling.
    let width_fit = window_width / TARGET_CONTENT_WIDTH;
    let height_fit = window_height / TARGET_CONTENT_HEIGHT;

    PREFERRED_DESKTOP_ZOOM
        .min(width_fit)
        .min(height_fit)
        .clamp(MIN_SAFE_ZOOM, PREFERRED_DESKTOP_ZOOM)
}

/// Update zoom when the native window is resized or Windows DPI scaling
/// changes. Use the logical viewport, not physical pixels, to avoid cramped
/// score registers and awkward scrolling on high-DPI school laptops.
fn refresh_native_zoom(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let size = window.inner_size()?;
    let scale = window.scale_factor()?.max(0.5);
    let width = size.width as f64 / scale;
    let height = size.height as f64 / scale;
    window.set_zoom(workspace_zoom_factor(width, height))?;
    Ok(())
}

fn configure_responsive_window(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let monitor = match window.current_monitor()? {
        Some(monitor) => Some(monitor),
        None => match window.primary_monitor()? {
            Some(monitor) => Some(monitor),
            None => window.available_monitors()?.into_iter().next(),
        },
    };

    let Some(monitor) = monitor else {
        // Even when monitor discovery is unavailable, keep the requested
        // Edusentia desktop workspace baseline.
        window.set_zoom(PREFERRED_DESKTOP_ZOOM)?;
        return Ok(());
    };

    // Tauri exposes the monitor work area excluding taskbars/docks in physical
    // pixels. Convert to logical pixels so Windows DPI scaling is respected.
    let scale = monitor.scale_factor().max(0.5);
    let work_area = monitor.work_area();
    let work_x = work_area.position.x as f64 / scale;
    let work_y = work_area.position.y as f64 / scale;
    let work_width = work_area.size.width as f64 / scale;
    let work_height = work_area.size.height as f64 / scale;

    if work_width <= 0.0 || work_height <= 0.0 {
        window.set_zoom(PREFERRED_DESKTOP_ZOOM)?;
        return Ok(());
    }

    // Keep the normal desktop experience generous while supporting smaller
    // school laptops, high-DPI displays and compact Windows devices.
    let min_width = work_width.min(760.0);
    let min_height = work_height.min(520.0);
    let target_width = (work_width * 0.92).min(1600.0).max(min_width);
    let target_height = (work_height * 0.90).min(1000.0).max(min_height);

    window.set_min_size(Some(LogicalSize::new(min_width, min_height)))?;
    window.set_size(LogicalSize::new(target_width, target_height))?;

    let x = work_x + ((work_width - target_width) / 2.0).max(0.0);
    let y = work_y + ((work_height - target_height) / 2.0).max(0.0);
    window.set_position(LogicalPosition::new(x, y))?;

    // Use WebView2/Tauri native zoom instead of CSS transform scaling. This
    // preserves pointer coordinates, fixed-position elements and scroll bounds.
    window.set_zoom(workspace_zoom_factor(target_width, target_height))?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn browser_backed_windows_launcher_requires_no_authentication_bridge() {
        assert_eq!(OFFICIAL_BROWSER_WORKSPACE, "https://app.edusentia.com/");
        assert!(!OFFICIAL_BROWSER_WORKSPACE.contains('?'));
        assert!(!OFFICIAL_BROWSER_WORKSPACE.contains('#'));
    }

    #[test]
    fn official_browser_fallback_is_fixed_and_contains_no_credentials() {
        assert_eq!(OFFICIAL_BROWSER_WORKSPACE, "https://app.edusentia.com/");
        assert!(!OFFICIAL_BROWSER_WORKSPACE.contains('?'));
        assert!(!OFFICIAL_BROWSER_WORKSPACE.contains('#'));
    }

    #[test]
    fn browser_profile_is_exe_owned_stable_and_engine_separated() {
        let local = std::env::temp_dir().join("edusentia-native-session-test");
        let chrome = isolated_browser_profile_dir(&local, "Chrome").unwrap();
        let edge = isolated_browser_profile_dir(&local, "Edge").unwrap();
        assert_eq!(chrome, isolated_browser_profile_dir(&local, "Chrome").unwrap());
        assert_ne!(chrome, edge);
        assert!(chrome.starts_with(&local));
        assert!(chrome.ends_with("IsolatedBrowserProfiles/Chrome"));
        assert!(edge.ends_with("IsolatedBrowserProfiles/Edge"));
        assert!(!chrome.to_string_lossy().contains("Google/Chrome/User Data"));
        assert!(isolated_browser_profile_dir(&local, "../Chrome").is_none());
        assert!(isolated_browser_profile_dir(&local, "").is_none());
        assert!(isolated_browser_profile_dir(std::path::Path::new("relative"), "Chrome").is_none());
    }

    #[test]
    fn native_whatsapp_sms_drafts_accept_only_trusted_destinations() {
        assert!(valid_messaging_target("https://wa.me/233208282330?text=Please%20review"));
        assert!(valid_messaging_target("sms:+233208282330?body=Please%20review"));
        assert!(valid_messaging_target("sms:%2B233208282330?body=Please%20review"));
        assert!(valid_messaging_target("sms:0241397124?body=Local%20reminder"));
        for blocked in [
            "https://wa.me.evil.example/233208282330?text=x",
            "https://wa.me@evil.example/233208282330?text=x",
            "https://wa.me/233208282330?text=x&redirect=https://evil.example",
            "https://wa.me/233208282330", "https://wa.me/abc?text=x",
            "file:///C:/Users/user/Desktop/report.txt", "javascript:alert(1)",
            "sms:123?body=x", "sms:+233208282330?body=x&unsafe=y",
            "https://wa.me/233208282330?text=x#fragment",
        ] { assert!(!valid_messaging_target(blocked), "unexpected accepted link"); }
    }

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 0.000_001
    }

    #[test]
    fn document_names_are_safe_and_retain_extensions() {
        assert_eq!(clean_document_name("../attendance/report.pdf"), "_attendance_report.pdf");
        assert_eq!(clean_document_name("Grade 3.pdf"), "Grade 3.pdf");
    }

    #[test]
    fn native_zoom_is_finite_with_laptop_and_high_dpi_equivalent_sizes() {
        for (w, h) in [(1600.0, 1000.0), (1256.0, 691.0), (800.0, 600.0),
                       (640.0, 420.0), (1280.0, 720.0)] {
            let zoom = workspace_zoom_factor(w, h);
            assert!(zoom.is_finite() && (0.55..=0.67).contains(&zoom));
            assert!(zoom > 0.0);
        }
    }

    #[test]
    fn desktop_uses_67_percent_baseline() {
        assert!(close(workspace_zoom_factor(1600.0, 1000.0), 0.67));
    }

    #[test]
    fn normal_laptop_keeps_67_percent_baseline() {
        assert!(close(workspace_zoom_factor(1256.0, 691.0), 0.67));
    }

    #[test]
    fn compact_width_zooms_farther_out_to_fit() {
        assert!(close(workspace_zoom_factor(800.0, 600.0), 0.625));
    }

    #[test]
    fn very_small_workspace_never_goes_below_safe_floor() {
        assert!(close(workspace_zoom_factor(500.0, 400.0), 0.55));
    }
}

fn configure_native_updater(app: &tauri::App) -> tauri::Result<()> {
    if option_env!("EDUSENTIA_NEON_ENABLE_NATIVE_UPDATER") != Some("1") {
        return Ok(());
    }

    app.handle()
        .plugin(tauri_plugin_updater::Builder::new().build())?;

    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        let updater = match handle.updater() {
            Ok(updater) => updater,
            Err(error) => {
                eprintln!("native_updater_unavailable: {error}");
                return;
            }
        };

        match updater.check().await {
            Ok(Some(update)) => {
                let target_version = update.version.clone();
                if let Err(error) = update.download_and_install(|_, _| {}, || {}).await {
                    eprintln!("native_update_failed version={target_version}: {error}");
                }
            }
            Ok(None) => {}
            Err(error) => eprintln!("native_update_check_failed: {error}"),
        }
    });

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![save_document, open_messaging_link, open_secure_browser_workspace])
        .setup(|app| {
            configure_native_updater(app)?;
            // create:false in the configuration lets us install the WebView2
            // download handler before the external Edusentia page starts.
            let config = app.config().app.windows.first()
                .ok_or("Main native window configuration is missing")?;
            let window = WebviewWindowBuilder::from_config(app.handle(), config)?
                // Identify the Windows host without depending on the optional
                // remote Tauri global, which service-worker restores may omit.
                // This flag affects only display and picker selection. Native
                // command authorization remains origin-scoped by Tauri ACL.
                .initialization_script(r#"
                  if (window.top === window &&
                      location.origin === 'https://app.edusentia.com' &&
                      location.pathname.startsWith('/')) {
                    Object.defineProperty(window, '__EDUSENTIA_WINDOWS_DESKTOP__',
                      {value: true, configurable: false});
                  }
                "#)
                // Open messaging drafts via the OS rather than attempting a
                // blocked popup inside WebView2. Legacy links still work
                // even when they do not use the new JavaScript adapter.
                .on_new_window(|url, _| {
                    if valid_messaging_target(url.as_str()) {
                        open_messaging_target_from_webview(url.as_str());
                        tauri::webview::NewWindowResponse::Deny
                    } else {
                        tauri::webview::NewWindowResponse::Allow
                    }
                })
                .on_navigation(|url| {
                    if valid_messaging_target(url.as_str()) {
                        open_messaging_target_from_webview(url.as_str());
                        false
                    } else { true }
                })
                .on_download(|_, event| {
                    match event {
                        DownloadEvent::Requested { .. } => true,
                        DownloadEvent::Finished { success, .. } => {
                            // URLs may contain short-lived file or user tokens.
                            // Never print a download URL or a local file path.
                            if !success { eprintln!("edusentia_native_download_failed"); }
                            true
                        }
                        _ => true, // DownloadEvent is non-exhaustive in Tauri 2.
                    }
                })
                .build()?;
            let _ = configure_responsive_window(&window);
            // The original responsive native installer adjusted its initial
            // size and zoom. Also track subsequent maximize/restore, resizing,
            // Windows display-scale changes and external monitor changes.
            // Do not modify school website CSS or authenticated API sessions.
            let resized_window = window.clone();
            window.on_window_event(move |event| {
                if matches!(event,
                    tauri::WindowEvent::Resized(_)
                    | tauri::WindowEvent::ScaleFactorChanged { .. }
                ) {
                    let _ = refresh_native_zoom(&resized_window);
                }
            });
            window.show()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Edusentia Enterprise Neon Edition");
}
