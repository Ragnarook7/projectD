use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{mpsc, Arc};
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, StreamTrait};
use ringbuf::traits::{Consumer, Producer, Split};
use ringbuf::HeapRb;
use tauri::{AppHandle, Emitter};

use super::codec::OpusVoiceCodec;
use super::devices::{device_display_name, format_cpal_error, resolve_input_device, resolve_output_device};
use super::engine::SharedAudioParams;
use super::resampler::MonoResampler;
use super::streams::{
    build_input_stream, build_output_stream, STREAM_ERR_BACKEND, STREAM_ERR_DEVICE_LOST,
    STREAM_ERR_NONE, STREAM_ERR_PERMISSION, STREAM_ERR_XRUN,
};
use super::types::{
    AudioDeviceKind, AudioLevelEvent, AUDIO_LEVEL_EVENT, FRAME_SAMPLES_20MS,
    LEVEL_EVENT_INTERVAL_MS, TARGET_SAMPLE_RATE,
};
use super::vad::VadProcessor;

const WORKER_IDLE_SLEEP: Duration = Duration::from_millis(4);
const INPUT_PULL_CHUNK: usize = 1024;

pub struct LoopbackLaunchConfig {
    pub app: AppHandle,
    pub input_id: Option<String>,
    pub output_id: Option<String>,
    pub params: Arc<SharedAudioParams>,
    pub stop_flag: Arc<AtomicBool>,
    pub ready_tx: mpsc::SyncSender<Result<(), String>>,
}

/// Exécute la boucle locale Opus dans un thread dédié (les streams `cpal` y restent confinés).
pub fn run_loopback_thread(cfg: LoopbackLaunchConfig) {
    let setup = match init_pipeline(&cfg) {
        Ok(pipeline) => pipeline,
        Err(err) => {
            let _ = cfg.ready_tx.send(Err(err));
            return;
        }
    };

    let _ = cfg.ready_tx.send(Ok(()));
    process_loop(setup, &cfg);
}

struct LoopbackPipeline {
    _input_stream: cpal::Stream,
    _output_stream: cpal::Stream,
    input_sample_rate: u32,
    input_channels: u16,
    in_cons: ringbuf::HeapCons<f32>,
    out_prod: ringbuf::HeapProd<f32>,
    in_resampler: MonoResampler,
    out_resampler: MonoResampler,
    codec: OpusVoiceCodec,
    vad: VadProcessor,
    stream_err: Arc<AtomicU8>,
}

fn init_pipeline(cfg: &LoopbackLaunchConfig) -> Result<LoopbackPipeline, String> {
    let host = cpal::default_host();
    let input_dev = resolve_input_device(&host, cfg.input_id.as_deref())?;
    let output_dev = resolve_output_device(&host, cfg.output_id.as_deref())?;

    let input_name = device_display_name(&input_dev, AudioDeviceKind::Input, 1);
    let output_name = device_display_name(&output_dev, AudioDeviceKind::Output, 1);

    let input_supported = input_dev
        .default_input_config()
        .map_err(|err| format_cpal_error(&format!("Config micro « {input_name} »"), &err))?;
    let output_supported = output_dev
        .default_output_config()
        .map_err(|err| format_cpal_error(&format!("Config sortie « {output_name} »"), &err))?;

    let input_sample_rate = input_supported.sample_rate();
    let input_channels = input_supported.channels();
    let output_sample_rate = output_supported.sample_rate();

    let in_resampler = MonoResampler::new(input_sample_rate, TARGET_SAMPLE_RATE)?;
    let out_resampler = MonoResampler::new(TARGET_SAMPLE_RATE, output_sample_rate)?;
    let codec = OpusVoiceCodec::new(true, false)?;

    let in_rb = HeapRb::<f32>::new((input_sample_rate as usize / 5).max(4096));
    let out_rb = HeapRb::<f32>::new((output_sample_rate as usize / 5).max(4096));
    let (in_prod, in_cons) = in_rb.split();
    let (out_prod, out_cons) = out_rb.split();

    let stream_err = Arc::new(AtomicU8::new(STREAM_ERR_NONE));
    let input_stream = build_input_stream(
        &input_dev,
        &input_name,
        input_supported.config(),
        input_supported.sample_format(),
        in_prod,
        Arc::clone(&stream_err),
    )?;
    let output_stream = build_output_stream(
        &output_dev,
        &output_name,
        output_supported.config(),
        output_supported.sample_format(),
        out_cons,
        Arc::clone(&stream_err),
    )?;

    output_stream
        .play()
        .map_err(|err| format_cpal_error(&format!("Démarrage sortie « {output_name} »"), &err))?;
    input_stream
        .play()
        .map_err(|err| format_cpal_error(&format!("Démarrage micro « {input_name} »"), &err))?;

    Ok(LoopbackPipeline {
        _input_stream: input_stream,
        _output_stream: output_stream,
        input_sample_rate,
        input_channels,
        in_cons,
        out_prod,
        in_resampler,
        out_resampler,
        codec,
        vad: VadProcessor::new(),
        stream_err,
    })
}

fn process_loop(mut p: LoopbackPipeline, cfg: &LoopbackLaunchConfig) {
    let mut raw_chunk = [0.0_f32; INPUT_PULL_CHUNK];
    let mut resampled_in = Vec::with_capacity(FRAME_SAMPLES_20MS * 6);
    let mut decoded_frame = [0.0_f32; FRAME_SAMPLES_20MS];
    let mut resampled_out = Vec::with_capacity(FRAME_SAMPLES_20MS * 4);

    let mut frames_encoded: u64 = 0;
    let mut frames_decoded: u64 = 0;
    let mut last_rms: f32 = 0.0;
    let mut last_dbfs: f32 = -96.0;
    let mut last_speaking = false;
    let mut last_emit = Instant::now();
    let emit_interval = Duration::from_millis(LEVEL_EVENT_INTERVAL_MS);

    while !cfg.stop_flag.load(Ordering::Acquire) {
        let err_code = p.stream_err.swap(STREAM_ERR_NONE, Ordering::AcqRel);
        if err_code != STREAM_ERR_NONE && err_code != STREAM_ERR_XRUN {
            log_stream_error(err_code);
            if err_code == STREAM_ERR_DEVICE_LOST || err_code == STREAM_ERR_PERMISSION {
                break;
            }
        }

        let mut progressed = false;
        loop {
            let popped = p.in_cons.pop_slice(&mut raw_chunk);
            if popped == 0 {
                break;
            }
            progressed = true;
            p.in_resampler.process(&raw_chunk[..popped], &mut resampled_in);
        }

        let snapshot = cfg.params.snapshot();
        let now = Instant::now();
        let mut consumed = 0_usize;

        while resampled_in.len().saturating_sub(consumed) >= FRAME_SAMPLES_20MS {
            let frame = &resampled_in[consumed..consumed + FRAME_SAMPLES_20MS];
            consumed += FRAME_SAMPLES_20MS;

            let metrics = p.vad.evaluate(frame, snapshot.vad_threshold, snapshot.muted, snapshot.deafened, now);
            last_rms = metrics.rms;
            last_dbfs = metrics.dbfs;
            last_speaking = metrics.is_speaking;

            if p.codec.roundtrip_frame(frame, &mut decoded_frame).is_ok() {
                frames_encoded += 1;
                frames_decoded += 1;
                let gain = if snapshot.muted || snapshot.deafened { 0.0 } else { snapshot.output_gain };
                for sample in &mut decoded_frame {
                    *sample = (*sample * gain).clamp(-1.0, 1.0);
                }
                resampled_out.clear();
                p.out_resampler.process(&decoded_frame, &mut resampled_out);
                let _ = p.out_prod.push_slice(&resampled_out);
            }
        }

        if consumed > 0 {
            resampled_in.drain(0..consumed);
        }

        if now.duration_since(last_emit) >= emit_interval {
            last_emit = now;
            let _ = cfg.app.emit(
                AUDIO_LEVEL_EVENT,
                AudioLevelEvent {
                    rms: last_rms,
                    dbfs: last_dbfs,
                    is_speaking: last_speaking,
                    sample_rate: p.input_sample_rate,
                    channels: p.input_channels,
                    frames_encoded,
                    frames_decoded,
                },
            );
        }

        if !progressed {
            std::thread::sleep(WORKER_IDLE_SLEEP);
        }
    }

    drop(p._input_stream);
    drop(p._output_stream);
    let _ = cfg.app.emit(
        AUDIO_LEVEL_EVENT,
        AudioLevelEvent::silent(p.input_sample_rate, p.input_channels),
    );
}

fn log_stream_error(code: u8) {
    let label = match code {
        STREAM_ERR_DEVICE_LOST => "périphérique audio perdu ou invalidé",
        STREAM_ERR_PERMISSION => "accès au microphone refusé",
        STREAM_ERR_BACKEND => "erreur backend audio",
        _ => "erreur flux audio",
    };
    eprintln!("[native-audio] {label}");
}
