#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod relay;

use relay::{PORT, RelayState};
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{Manager, State};

#[tauri::command]
fn relay_status(state: State<'_, RelayState>) -> serde_json::Value {
    serde_json::json!({ "running": state.is_running(), "url": format!("http://127.0.0.1:{PORT}"), "token": state.token })
}

#[tauri::command]
fn start_relay(state: State<'_, RelayState>) -> Result<(), String> { state.start() }

#[tauri::command]
fn stop_relay(state: State<'_, RelayState>) { state.stop() }

fn main() {
    let state = RelayState::new().expect("could not initialize v0id Relay");
    tauri::Builder::default()
        .manage(state)
        .invoke_handler(tauri::generate_handler![relay_status, start_relay, stop_relay])
        .setup(|app| {
            app.state::<RelayState>().start().map_err(std::io::Error::other)?;
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let open = MenuItemBuilder::with_id("open", "Open v0id Relay").build(app)?;
            let start = MenuItemBuilder::with_id("start", "Start relay").build(app)?;
            let stop = MenuItemBuilder::with_id("stop", "Stop relay").build(app)?;
            let quit = MenuItemBuilder::with_id("quit", "Quit v0id Relay").build(app)?;
            let menu = MenuBuilder::new(app).items(&[&open, &start, &stop]).separator().item(&quit).build()?;
            let mut tray = TrayIconBuilder::new().menu(&menu).tooltip("v0id Relay");
            if let Some(icon) = app.default_window_icon().cloned() { tray = tray.icon(icon); }
            tray.on_menu_event(|app, event| {
                let relay = app.state::<RelayState>();
                match event.id().as_ref() {
                    "open" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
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
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                // Closing the window leaves the companion in the menu bar / tray.
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running v0id Relay");
}
