use tauri::{AppHandle, State};

use super::devices;
use super::engine::AudioEngineState;
use super::types::AudioDevicesResponse;

#[tauri::command]
pub fn audio_list_devices() -> Result<AudioDevicesResponse, String> {
    devices::list_devices()
}

#[tauri::command]
pub fn audio_start_loopback(
    app: AppHandle,
    state: State<'_, AudioEngineState>,
    input_id: Option<String>,
    output_id: Option<String>,
    vad_threshold: f32,
    output_gain: f32,
) -> Result<(), String> {
    state.start_loopback(app, input_id, output_id, vad_threshold, output_gain)
}

#[tauri::command]
pub fn audio_stop_loopback(state: State<'_, AudioEngineState>) -> Result<(), String> {
    state.stop_loopback()
}

#[tauri::command]
pub fn audio_set_state(
    state: State<'_, AudioEngineState>,
    muted: bool,
    deafened: bool,
    vad_threshold: f32,
    output_gain: f32,
) -> Result<(), String> {
    state.set_state(muted, deafened, vad_threshold, output_gain);
    Ok(())
}

#[tauri::command]
pub fn audio_select_devices(
    app: AppHandle,
    state: State<'_, AudioEngineState>,
    input_id: Option<String>,
    output_id: Option<String>,
) -> Result<(), String> {
    state.select_devices(app, input_id, output_id)
}
