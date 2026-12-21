use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread::JoinHandle;

use tauri::AppHandle;

use super::worker::{run_loopback_thread, LoopbackLaunchConfig};

const DEFAULT_VAD_THRESHOLD: f32 = 0.022;
const DEFAULT_OUTPUT_GAIN: f32 = 1.0;

#[derive(Debug, Clone, Copy)]
pub struct AudioParamsSnapshot {
    pub muted: bool,
    pub deafened: bool,
    pub vad_threshold: f32,
    pub output_gain: f32,
}

/// Paramètres atomiques lus sans verrou par le thread de traitement audio.
pub struct SharedAudioParams {
    muted: AtomicBool,
    deafened: AtomicBool,
    vad_threshold_bits: AtomicU32,
    output_gain_bits: AtomicU32,
}

impl Default for SharedAudioParams {
    fn default() -> Self {
        Self {
            muted: AtomicBool::new(false),
            deafened: AtomicBool::new(false),
            vad_threshold_bits: AtomicU32::new(DEFAULT_VAD_THRESHOLD.to_bits()),
            output_gain_bits: AtomicU32::new(DEFAULT_OUTPUT_GAIN.to_bits()),
        }
    }
}

impl SharedAudioParams {
    pub fn update(&self, muted: bool, deafened: bool, vad_threshold: f32, output_gain: f32) {
        self.muted.store(muted, Ordering::Release);
        self.deafened.store(deafened, Ordering::Release);
        self.set_thresholds(vad_threshold, output_gain);
    }

    pub fn set_thresholds(&self, vad_threshold: f32, output_gain: f32) {
        let clamped_vad = vad_threshold.clamp(0.0005, 1.0);
        let clamped_gain = output_gain.clamp(0.0, 2.0);
        self.vad_threshold_bits
            .store(clamped_vad.to_bits(), Ordering::Release);
        self.output_gain_bits
            .store(clamped_gain.to_bits(), Ordering::Release);
    }

    pub fn snapshot(&self) -> AudioParamsSnapshot {
        AudioParamsSnapshot {
            muted: self.muted.load(Ordering::Acquire),
            deafened: self.deafened.load(Ordering::Acquire),
            vad_threshold: f32::from_bits(self.vad_threshold_bits.load(Ordering::Acquire)),
            output_gain: f32::from_bits(self.output_gain_bits.load(Ordering::Acquire)),
        }
    }
}

struct ActiveLoopback {
    stop_flag: Arc<AtomicBool>,
    worker: Option<JoinHandle<()>>,
}

impl ActiveLoopback {
    fn shutdown(mut self) {
        self.stop_flag.store(true, Ordering::Release);
        if let Some(handle) = self.worker.take() {
            let _ = handle.join();
        }
    }
}

#[derive(Default)]
struct EngineInner {
    selected_input_id: Option<String>,
    selected_output_id: Option<String>,
    active_loopback: Option<ActiveLoopback>,
}

/// État partagé Tauri (`tauri::State`) pilotant le moteur audio natif.
pub struct AudioEngineState {
    params: Arc<SharedAudioParams>,
    inner: Mutex<EngineInner>,
}

impl Default for AudioEngineState {
    fn default() -> Self {
        Self {
            params: Arc::new(SharedAudioParams::default()),
            inner: Mutex::new(EngineInner::default()),
        }
    }
}

impl AudioEngineState {
    pub fn start_loopback(
        &self,
        app: AppHandle,
        input_id: Option<String>,
        output_id: Option<String>,
        vad_threshold: f32,
        output_gain: f32,
    ) -> Result<(), String> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| "État audio interne indisponible.".to_owned())?;

        // Garde anti-double démarrage : ignore silencieusement si déjà actif.
        if inner.active_loopback.is_some() {
            self.params.set_thresholds(vad_threshold, output_gain);
            return Ok(());
        }

        if let Some(id) = input_id {
            inner.selected_input_id = normalize_device_id(id);
        }
        if let Some(id) = output_id {
            inner.selected_output_id = normalize_device_id(id);
        }
        self.params.set_thresholds(vad_threshold, output_gain);

        let session = spawn_loopback_session(
            app,
            inner.selected_input_id.clone(),
            inner.selected_output_id.clone(),
            Arc::clone(&self.params),
        )?;
        inner.active_loopback = Some(session);
        Ok(())
    }

    pub fn stop_loopback(&self) -> Result<(), String> {
        let active = {
            let mut inner = self
                .inner
                .lock()
                .map_err(|_| "État audio interne indisponible.".to_owned())?;
            inner.active_loopback.take()
        };

        if let Some(session) = active {
            session.shutdown();
        }
        Ok(())
    }

    pub fn set_state(&self, muted: bool, deafened: bool, vad_threshold: f32, output_gain: f32) {
        self.params
            .update(muted, deafened, vad_threshold, output_gain);
    }

    pub fn select_devices(
        &self,
        app: AppHandle,
        input_id: Option<String>,
        output_id: Option<String>,
    ) -> Result<(), String> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| "État audio interne indisponible.".to_owned())?;

        inner.selected_input_id = input_id.and_then(normalize_device_id);
        inner.selected_output_id = output_id.and_then(normalize_device_id);

        if let Some(previous) = inner.active_loopback.take() {
            previous.shutdown();
            let restarted = spawn_loopback_session(
                app,
                inner.selected_input_id.clone(),
                inner.selected_output_id.clone(),
                Arc::clone(&self.params),
            )?;
            inner.active_loopback = Some(restarted);
        }

        Ok(())
    }
}

impl Drop for AudioEngineState {
    fn drop(&mut self) {
        if let Ok(mut inner) = self.inner.lock() {
            if let Some(session) = inner.active_loopback.take() {
                session.shutdown();
            }
        }
    }
}

fn normalize_device_id(id: String) -> Option<String> {
    let trimmed = id.trim();
    if trimmed.is_empty() || trimmed == "default" {
        None
    } else {
        Some(trimmed.to_owned())
    }
}

fn spawn_loopback_session(
    app: AppHandle,
    input_id: Option<String>,
    output_id: Option<String>,
    params: Arc<SharedAudioParams>,
) -> Result<ActiveLoopback, String> {
    let stop_flag = Arc::new(AtomicBool::new(false));
    let (ready_tx, ready_rx) = mpsc::sync_channel::<Result<(), String>>(1);
    let config = LoopbackLaunchConfig {
        app,
        input_id,
        output_id,
        params,
        stop_flag: Arc::clone(&stop_flag),
        ready_tx,
    };

    let worker = std::thread::Builder::new()
        .name("projectd-audio-worker".to_owned())
        .spawn(move || run_loopback_thread(config))
        .map_err(|err| format!("Impossible de créer le thread audio natif : {err}"))?;

    match ready_rx.recv() {
        Ok(Ok(())) => Ok(ActiveLoopback {
            stop_flag,
            worker: Some(worker),
        }),
        Ok(Err(err)) => {
            let _ = worker.join();
            Err(err)
        }
        Err(_) => {
            let _ = worker.join();
            Err("Le thread audio natif s'est arrêté de façon inattendue au démarrage.".to_owned())
        }
    }
}
