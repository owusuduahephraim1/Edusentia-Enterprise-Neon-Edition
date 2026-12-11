#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Production Windows releases use an actual supported browser engine for
    // Cloudflare Turnstile, instead of the WebView2 context that failed on
    // physical devices. The old native window is a last-resort fallback only.
    if edusentia_enterprise_neon_lib::launch_supported_windows_client() {
        return;
    }
    edusentia_enterprise_neon_lib::run();
}
