//! Moteur audio natif cross-plateforme (étape 1 : capture/lecture locale + Opus + VAD).

mod codec;
pub mod commands;
mod devices;
mod engine;
mod resampler;
mod streams;
pub mod types;
mod vad;
mod worker;

pub use engine::AudioEngineState;
