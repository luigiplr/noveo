#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod agents;
mod host;
mod local_tls;
mod mcp;
mod pairing;
mod phone;
mod relay;
mod wisp;

use relay::{PORT, RelayState};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::menu::{MenuBuilder, MenuItem, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_updater::UpdaterExt;

#[tauri::command]
fn relay_status(state: tauri::State<'_, RelayState>) -> serde_json::Value {
    serde_json::json!({ "running": state.is_running(), "url": format!("http://127.0.0.1:{PORT}"), "token": state.pairing.master() })
}

#[tauri::command]
fn start_relay(state: tauri::State<'_, RelayState>) -> Result<(), String> {
    state.start()
}

#[tauri::command]
fn stop_relay(state: tauri::State<'_, RelayState>) {
    state.stop()
}

/// The tray items we update in place as the relay or updater changes state.
struct TrayMenu {
    status: MenuItem<Wry>,
    toggle: MenuItem<Wry>,
    update: MenuItem<Wry>,
    safari: MenuItem<Wry>,
    tray: tauri::tray::TrayIcon<Wry>,
    checking: AtomicBool,
}

const SAFARI_SET_UP: &str = "Safari is set up";
const SET_UP_SAFARI: &str = "Set up Safari…";

/// Safari won't call http://127.0.0.1 from noveo.dev, so the Relay also answers over HTTPS with
/// this Mac's own certificate (local_tls.rs). It sets that up by itself on its first launch on a
/// Mac (`asked` false) and again from the menu. macOS asks for the password to trust it; that wait
/// runs off the main thread. A prompt turned down at launch isn't shown at every launch after.
fn set_up_safari(app: AppHandle, asked: bool) {
    let Some(menu) = app.try_state::<TrayMenu>() else {
        return;
    };
    let _ = menu.safari.set_text("Setting up Safari…");
    let _ = menu.safari.set_enabled(false);
    std::thread::spawn(move || {
        let result = local_tls::set_up();
        if result.is_ok() {
            app.state::<RelayState>().start_tls();
        }
        local_tls::set_declined(result.is_err() && !asked);
        let Some(menu) = app.try_state::<TrayMenu>() else {
            return;
        };
        let _ = menu.safari.set_text(if result.is_ok() {
            SAFARI_SET_UP
        } else {
            "Couldn't set up Safari. Try again"
        });
        let _ = menu.safari.set_enabled(true);
    });
}

fn tray_icon(running: bool) -> tauri::image::Image<'static> {
    let bytes: &[u8] = if running {
        include_bytes!("../icons/trayRunning.png")
    } else {
        include_bytes!("../icons/trayStopped.png")
    };
    tauri::image::Image::from_bytes(bytes).expect("valid tray icon")
}

fn refresh_relay_menu(app: &AppHandle) {
    let Some(menu) = app.try_state::<TrayMenu>() else {
        return;
    };
    let relay = app.state::<RelayState>();
    let running = relay.is_running();
    let (status, toggle) = if running {
        (format!("Running on 127.0.0.1:{PORT}"), "Stop relay")
    } else if let Some(error) = relay.error() {
        (format!("Stopped: {error}"), "Start relay")
    } else {
        ("Stopped".to_string(), "Start relay")
    };
    let _ = menu.status.set_text(status);
    let _ = menu.toggle.set_text(toggle);
    let icon = tray_icon(running);
    if running {
        let _ = menu.tray.set_icon(Some(icon));
    } else {
        let _ = menu.tray.set_icon_templated(Some(icon));
    }
    let _ = menu
        .tray
        .set_tooltip(Some(format!("Noveo Relay — {toggle}")));
}

/// Checks GitHub Releases for a signed update; installs and relaunches when one is found.
/// Silent on network errors and "already up to date" unless the visitor asked from the menu.
fn check_for_updates(app: AppHandle, manual: bool) {
    let Some(menu) = app.try_state::<TrayMenu>() else {
        return;
    };
    if menu.checking.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let result = tauri::async_runtime::block_on(async {
            if let Some(m) = app.try_state::<TrayMenu>() {
                let _ = m.update.set_text("Checking for updates…");
            }
            let updater = app.updater()?;
            let Some(update) = updater.check().await? else {
                return Ok::<bool, tauri_plugin_updater::Error>(false);
            };
            if let Some(m) = app.try_state::<TrayMenu>() {
                let _ = m
                    .update
                    .set_text(format!("Downloading v{}…", update.version));
            }
            update.download_and_install(|_, _| {}, || {}).await?;
            Ok(true)
        });
        let m = app.try_state::<TrayMenu>();
        match result {
            Ok(true) => {
                if let Some(m) = &m {
                    let _ = m.update.set_text("Restarting to update…");
                }
                // Give the new binary a clean start, then swap into it.
                std::thread::sleep(Duration::from_millis(400));
                app.restart();
            }
            Ok(false) => {
                if manual {
                    if let Some(m) = &m {
                        let _ = m.update.set_text("You're up to date");
                    }
                    std::thread::sleep(Duration::from_secs(2));
                }
            }
            Err(error) => {
                eprintln!("[relay] update check failed: {error}");
                if manual {
                    if let Some(m) = &m {
                        let _ = m.update.set_text("Update check failed — try again");
                    }
                    std::thread::sleep(Duration::from_secs(3));
                }
            }
        }
        if let Some(m) = &m {
            let _ = m.update.set_text("Check for updates…");
            m.checking.store(false, Ordering::SeqCst);
        }
    });
}

fn main() {
    // Chrome starts this same program for the extension's native channel (dev.noveo.relay), with
    // the extension's origin as an argument and the messages on stdin: answer those and exit
    // when Chrome closes the pipe, with no tray, no window and no loopback server.
    if std::env::args()
        .skip(1)
        .any(|a| a.starts_with("chrome-extension://"))
    {
        relay::native_host();
        return;
    }
    let state = RelayState::new().expect("could not initialize Noveo Relay");
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            relay_status,
            start_relay,
            stop_relay
        ])
        .setup(|app| {
            app.state::<RelayState>().host.attach(app.handle().clone());
            if let Err(error) = app.autolaunch().enable() {
                eprintln!("[relay] could not enable start on login: {error}");
            }
            let _ = app.state::<RelayState>().start();
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            // Tauri's macOS runtime still dereferences a window on startup. Keep this one
            // permanently hidden: the user only ever sees the menu-bar / tray icon.
            tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("about:blank".into()),
            )
            .visible(false)
            .build()?;

            let status = MenuItemBuilder::with_id("status", "Stopped")
                .enabled(false)
                .build(app)?;
            let copy = MenuItemBuilder::with_id("copy", "Copy pairing token").build(app)?;
            let toggle = MenuItemBuilder::with_id("toggle", "Stop relay").build(app)?;
            let update = MenuItemBuilder::with_id("update", "Check for updates…").build(app)?;
            let safari = MenuItemBuilder::with_id(
                "safari",
                if local_tls::is_set_up() {
                    SAFARI_SET_UP
                } else {
                    SET_UP_SAFARI
                },
            )
            .build(app)?;
            let quit = MenuItemBuilder::with_id("quit", "Quit Noveo Relay").build(app)?;
            // The release version (tauri.conf.json), not Cargo's.
            let version = MenuItemBuilder::with_id(
                "version",
                format!("Version {}", app.package_info().version),
            )
            .enabled(false)
            .build(app)?;
            // Only Safari on a Mac needs local HTTPS (local_tls.rs).
            #[cfg(target_os = "macos")]
            let items: &[&dyn tauri::menu::IsMenuItem<Wry>] =
                &[&status, &toggle, &copy, &safari, &update];
            #[cfg(not(target_os = "macos"))]
            let items: &[&dyn tauri::menu::IsMenuItem<Wry>] = &[&status, &toggle, &copy, &update];
            let menu = MenuBuilder::new(app)
                .items(items)
                .separator()
                .items(&[&version, &quit])
                .build()?;
            let tray = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Noveo Relay")
                .icon_templated(tray_icon(false))
                .build(app)?;
            tray.on_menu_event(|app, event| match event.id().as_ref() {
                "copy" => {
                    let relay = app.state::<RelayState>();
                    if let Ok(mut clipboard) = arboard::Clipboard::new() {
                        let _ = clipboard.set_text(relay.pairing.master());
                    }
                }
                "toggle" => {
                    let relay = app.state::<RelayState>();
                    if relay.is_running() {
                        relay.stop();
                    } else {
                        let _ = relay.start();
                    }
                    refresh_relay_menu(app);
                }
                "update" => check_for_updates(app.clone(), true),
                "safari" => set_up_safari(app.clone(), true),
                "quit" => {
                    app.state::<RelayState>().stop();
                    app.exit(0);
                }
                _ => {}
            });
            app.manage(TrayMenu {
                status,
                toggle,
                update,
                safari,
                tray,
                checking: AtomicBool::new(false),
            });
            refresh_relay_menu(app.handle());
            // On a Mac, ready for Safari from the start (local_tls.rs).
            #[cfg(target_os = "macos")]
            if !local_tls::is_set_up() && !local_tls::declined() {
                set_up_safari(app.handle().clone(), false);
            }
            // Check shortly after launch, then every six hours while the Relay stays in the tray.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(10));
                loop {
                    check_for_updates(handle.clone(), false);
                    std::thread::sleep(Duration::from_secs(6 * 60 * 60));
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Noveo Relay");
}
