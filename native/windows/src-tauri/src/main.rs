#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Native-first Edusentia workspace, restored from the working WebView2
    // architecture used by earlier Windows installers. Its dedicated native
    // profile is separate from Chrome/Edge and survives app updates.
    //
    // A legitimate Cloudflare challenge may not complete in WebView2 on all
    // machines. In that case the UI offers a user-initiated isolated Chrome/Edge
    // fallback. Never weaken Siteverify, MFA, or share browser cookies.
    edusentia_enterprise_neon_lib::run();
}
