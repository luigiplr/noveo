#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod relay;

use relay::{PORT, RelayState};
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::Manager;

#[tauri::command]
fn relay_status(state: tauri::State<'_, RelayState>) -> serde_json::Value {
    serde_json::json!({ "running": state.is_running(), "url": format!("http://127.0.0.1:{PORT}"), "token": state.token })
}

#[tauri::command]
fn start_relay(state: tauri::State<'_, RelayState>) -> Result<(), String> { state.start() }

#[tauri::command]
fn stop_relay(state: tauri::State<'_, RelayState>) { state.stop() }

fn main() {
    let state = RelayState::new().expect("could not initialize Noveo Relay");
    tauri::Builder::default()
        .manage(state)
        .invoke_handler(tauri::generate_handler![relay_status, start_relay, stop_relay])
        .setup(|app| {
            app.state::<RelayState>().start().map_err(std::io::Error::other)?;
            // The browser extension's native channel uses no loopback HTTP at all.
            let native = app.state::<RelayState>().inner().clone();
            std::thread::spawn(move || relay::native_host(&native));
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            // Tauri's macOS runtime still dereferences a window on startup. Keep this one
            // permanently hidden: the user only ever sees the menu-bar / tray icon.
            tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::App("about:blank".into()))
                .visible(false)
                .build()?;

            let copy = MenuItemBuilder::with_id("copy", "Copy pairing token").build(app)?;
            let start = MenuItemBuilder::with_id("start", "Start relay").build(app)?;
            let stop = MenuItemBuilder::with_id("stop", "Stop relay").build(app)?;
            let quit = MenuItemBuilder::with_id("quit", "Quit Noveo Relay").build(app)?;
            let menu = MenuBuilder::new(app).items(&[&copy, &start, &stop]).separator().item(&quit).build()?;
            let tray_icon = tauri::image::Image::from_bytes(include_bytes!("../icons/trayTemplate.png"))?;
            let tray = TrayIconBuilder::new().menu(&menu).tooltip("Noveo Relay").icon_templated(tray_icon);
            tray.on_menu_event(|app, event| {
                let relay = app.state::<RelayState>();
                match event.id().as_ref() {
                    "copy" => {
                        if let Ok(mut clipboard) = arboard::Clipboard::new() {
                            let _ = clipboard.set_text(relay.token.clone());
                        }
                    }
                    "start" => { let _ = relay.start(); }
                    "stop" => relay.stop(),
                    "quit" => app.exit(0),
                    _ => {}
                }
            }).build(app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Noveo Relay");
}
