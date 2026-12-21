mod audio;
mod audio_capture;
mod shortcuts;

use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{Manager, WindowEvent};

#[cfg(target_os = "macos")]
mod macos_webkit {
    use std::ffi::{c_char, c_void, CStr};
    use objc2::runtime::{AnyClass, AnyObject, Bool, Sel};
    use objc2::{msg_send, sel};

    fn responds_to(obj: *mut AnyObject, selector: Sel) -> bool {
        if obj.is_null() {
            return false;
        }
        let result: Bool = unsafe { msg_send![obj, respondsToSelector: selector] };
        result.as_bool()
    }

    fn nsstring_to_str(obj: *mut AnyObject) -> Option<String> {
        if obj.is_null() || !responds_to(obj, sel!(UTF8String)) {
            return None;
        }
        let ptr: *const c_char = unsafe { msg_send![obj, UTF8String] };
        if ptr.is_null() {
            return None;
        }
        unsafe { CStr::from_ptr(ptr) }.to_str().ok().map(str::to_owned)
    }

    pub fn enable_media_devices(raw_webview: *mut c_void) {
        let wk_webview: *mut AnyObject = raw_webview.cast();
        if wk_webview.is_null() {
            eprintln!("[webkit-media] WKWebView pointer is null; skipped");
            return;
        }
        if !responds_to(wk_webview, sel!(configuration)) {
            eprintln!("[webkit-media] WKWebView does not respond to configuration; skipped");
            return;
        }

        let config: *mut AnyObject = unsafe { msg_send![wk_webview, configuration] };
        if config.is_null() {
            eprintln!("[webkit-media] WKWebViewConfiguration is null; skipped");
            return;
        }

        if responds_to(config, sel!(setMediaTypesRequiringUserActionForPlayback:)) {
            let _: () = unsafe {
                msg_send![config, setMediaTypesRequiringUserActionForPlayback: 0usize]
            };
            let current = if responds_to(config, sel!(mediaTypesRequiringUserActionForPlayback)) {
                let val: usize = unsafe { msg_send![config, mediaTypesRequiringUserActionForPlayback] };
                Some(val)
            } else {
                None
            };
            eprintln!(
                "[webkit-media] configuration.mediaTypesRequiringUserActionForPlayback={current:?}"
            );
        } else {
            eprintln!(
                "[webkit-media] WKWebViewConfiguration does not respond to setMediaTypesRequiringUserActionForPlayback:; skipped"
            );
        }

        let media_capture_enabled = if responds_to(config, sel!(_mediaCaptureEnabled)) {
            let val: Bool = unsafe { msg_send![config, _mediaCaptureEnabled] };
            Some(val.as_bool())
        } else {
            None
        };
        eprintln!(
            "[webkit-media] configuration._mediaCaptureEnabled={media_capture_enabled:?}"
        );

        if !responds_to(config, sel!(preferences)) {
            eprintln!("[webkit-media] WKWebViewConfiguration does not respond to preferences");
            return;
        }
        let prefs: *mut AnyObject = unsafe { msg_send![config, preferences] };
        if prefs.is_null() {
            eprintln!("[webkit-media] WKPreferences is null; skipped");
            return;
        }

        let Some(prefs_class) = AnyClass::get(c"WKPreferences") else {
            eprintln!("[webkit-media] WKPreferences class not found");
            return;
        };
        if !prefs_class.metaclass().responds_to(sel!(_features)) {
            eprintln!("[webkit-media] WKPreferences does not respond to +_features");
            return;
        }
        if !responds_to(prefs, sel!(_setEnabled:forFeature:)) {
            eprintln!("[webkit-media] WKPreferences does not respond to -_setEnabled:forFeature:");
            return;
        }

        let features: *mut AnyObject = unsafe { msg_send![prefs_class, _features] };
        if features.is_null()
            || !responds_to(features, sel!(count))
            || !responds_to(features, sel!(objectAtIndex:))
        {
            eprintln!("[webkit-media] WKPreferences._features is null or not indexable");
            return;
        }

        let count: usize = unsafe { msg_send![features, count] };
        let can_query = responds_to(prefs, sel!(_isEnabledForFeature:));
        let mut found = false;

        for idx in 0..count {
            let feature: *mut AnyObject = unsafe { msg_send![features, objectAtIndex: idx] };
            if feature.is_null() || !responds_to(feature, sel!(key)) {
                continue;
            }
            let key_obj: *mut AnyObject = unsafe { msg_send![feature, key] };
            if nsstring_to_str(key_obj).as_deref() != Some("MediaDevicesEnabled") {
                continue;
            }

            found = true;
            let was_enabled = if can_query {
                let val: Bool = unsafe { msg_send![prefs, _isEnabledForFeature: feature] };
                Some(val.as_bool())
            } else {
                None
            };

            if was_enabled != Some(true) {
                let _: () = unsafe { msg_send![prefs, _setEnabled: Bool::YES, forFeature: feature] };
            }

            let now_enabled = if can_query {
                let val: Bool = unsafe { msg_send![prefs, _isEnabledForFeature: feature] };
                Some(val.as_bool())
            } else {
                None
            };
            let pref_prop = if responds_to(prefs, sel!(_mediaDevicesEnabled)) {
                let val: Bool = unsafe { msg_send![prefs, _mediaDevicesEnabled] };
                Some(val.as_bool())
            } else {
                None
            };

            let mut reloaded = false;
            if was_enabled != Some(true) && responds_to(wk_webview, sel!(reload)) {
                let current_url: *mut AnyObject = if responds_to(wk_webview, sel!(URL)) {
                    unsafe { msg_send![wk_webview, URL] }
                } else {
                    std::ptr::null_mut()
                };
                if !current_url.is_null() {
                    let _: *mut AnyObject = unsafe { msg_send![wk_webview, reload] };
                    reloaded = true;
                }
            }

            eprintln!(
                "[webkit-media] MediaDevicesEnabled found: was_enabled={was_enabled:?}, now_enabled={now_enabled:?}, _mediaDevicesEnabled={pref_prop:?}, reloaded={reloaded}"
            );
            break;
        }

        if !found {
            eprintln!("[webkit-media] MediaDevicesEnabled feature not found in WKPreferences._features ({count} features inspected)");
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(audio::AudioEngineState::default())
        .on_permission_request(|_webview, kind| match kind {
            PermissionKind::Microphone => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        .invoke_handler(tauri::generate_handler![
            audio::commands::audio_list_devices,
            audio::commands::audio_start_loopback,
            audio::commands::audio_stop_loopback,
            audio::commands::audio_set_state,
            audio::commands::audio_select_devices,
        ])
        .on_window_event(|window, event| {
            if matches!(event, WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed) {
                let _ = window.state::<audio::AudioEngineState>().stop_loopback();
            }
        })
        .setup(|_app| {
            #[cfg(target_os = "macos")]
            if let Some(window) = _app.get_webview_window("main") {
                let _ = window.with_webview(|webview| {
                    macos_webkit::enable_media_devices(webview.inner());
                });
            }
            #[cfg(target_os = "linux")]
            if let Some(window) = _app.get_webview_window("main") {
                let _ = window.with_webview(|webview| {
                    use webkit2gtk::{SettingsExt, WebViewExt};
                    if let Some(settings) = webview.inner().settings() {
                        settings.set_enable_media_stream(true);
                        settings.set_enable_webrtc(true);
                        settings.set_media_playback_requires_user_gesture(false);
                    }
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
