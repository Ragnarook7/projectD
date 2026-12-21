use serde::Serialize;

/// Fréquence d'échantillonnage cible unique (WebRTC / Opus).
pub const TARGET_SAMPLE_RATE: u32 = 48_000;

/// Nombre d'échantillons mono pour une trame Opus de 20 ms à 48 kHz.
pub const FRAME_SAMPLES_20MS: usize = 960;

/// Débit cible Opus pour la voix (en bits/s). Plage recommandée : 48–64 kbps.
pub const OPUS_BITRATE_BPS: u32 = 64_000;

/// Pourcentage de perte paquet anticipé pour calibrer la redondance FEC in-band.
pub const OPUS_PACKET_LOSS_PERCENT: u32 = 10;

/// Taille maximale de buffer pour un paquet Opus encodé (RFC 6716 : <= 1275 octets/trame).
pub const MAX_OPUS_PACKET_BYTES: usize = 1500;

/// Cadence d'émission des événements Tauri `audio-level` (~20 Hz).
pub const LEVEL_EVENT_INTERVAL_MS: u64 = 50;

/// Nom de l'événement Tauri émis vers le frontend React.
pub const AUDIO_LEVEL_EVENT: &str = "audio-level";

/// Valeur plancher dBFS affichée en cas de silence numérique.
pub const MIN_DBFS: f32 = -96.0;

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AudioDeviceKind {
    Input,
    Output,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
    pub kind: AudioDeviceKind,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDevicesResponse {
    pub inputs: Vec<AudioDeviceInfo>,
    pub outputs: Vec<AudioDeviceInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioLevelEvent {
    pub rms: f32,
    pub dbfs: f32,
    pub is_speaking: bool,
    pub sample_rate: u32,
    pub channels: u16,
    pub frames_encoded: u64,
    pub frames_decoded: u64,
}

impl AudioLevelEvent {
    pub fn silent(sample_rate: u32, channels: u16) -> Self {
        Self {
            rms: 0.0,
            dbfs: MIN_DBFS,
            is_speaking: false,
            sample_rate,
            channels,
            frames_encoded: 0,
            frames_decoded: 0,
        }
    }
}
