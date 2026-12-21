use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Arc;

use cpal::traits::DeviceTrait;
use cpal::{Device, ErrorKind, Sample, SampleFormat, SizedSample, Stream, StreamConfig, I24};
use ringbuf::traits::{Consumer, Producer};
use ringbuf::{HeapCons, HeapProd};

use super::devices::format_cpal_error;

pub const STREAM_ERR_NONE: u8 = 0;
pub const STREAM_ERR_XRUN: u8 = 1;
pub const STREAM_ERR_DEVICE_LOST: u8 = 2;
pub const STREAM_ERR_PERMISSION: u8 = 3;
pub const STREAM_ERR_BACKEND: u8 = 4;

fn classify_stream_error(err: &cpal::Error) -> u8 {
    match err.kind() {
        ErrorKind::Xrun | ErrorKind::DeviceChanged => STREAM_ERR_XRUN,
        ErrorKind::DeviceNotAvailable | ErrorKind::StreamInvalidated => STREAM_ERR_DEVICE_LOST,
        ErrorKind::PermissionDenied => STREAM_ERR_PERMISSION,
        _ => STREAM_ERR_BACKEND,
    }
}

pub fn build_input_stream(
    device: &Device,
    name: &str,
    config: StreamConfig,
    format: SampleFormat,
    prod: HeapProd<f32>,
    err_flag: Arc<AtomicU8>,
) -> Result<Stream, String> {
    let context = format!("Ouverture du microphone « {name} »");
    match format {
        SampleFormat::F32 => make_in::<f32>(device, config, prod, err_flag, &context),
        SampleFormat::F64 => make_in::<f64>(device, config, prod, err_flag, &context),
        SampleFormat::I16 => make_in::<i16>(device, config, prod, err_flag, &context),
        SampleFormat::I24 => make_in::<I24>(device, config, prod, err_flag, &context),
        SampleFormat::I32 => make_in::<i32>(device, config, prod, err_flag, &context),
        SampleFormat::I8 => make_in::<i8>(device, config, prod, err_flag, &context),
        SampleFormat::U8 => make_in::<u8>(device, config, prod, err_flag, &context),
        SampleFormat::U16 => make_in::<u16>(device, config, prod, err_flag, &context),
        other => Err(format!(
            "{context} : format d'échantillon non supporté ({other:?})."
        )),
    }
}

pub fn build_output_stream(
    device: &Device,
    name: &str,
    config: StreamConfig,
    format: SampleFormat,
    cons: HeapCons<f32>,
    err_flag: Arc<AtomicU8>,
) -> Result<Stream, String> {
    let context = format!("Ouverture de la sortie « {name} »");
    match format {
        SampleFormat::F32 => make_out::<f32>(device, config, cons, err_flag, &context),
        SampleFormat::F64 => make_out::<f64>(device, config, cons, err_flag, &context),
        SampleFormat::I16 => make_out::<i16>(device, config, cons, err_flag, &context),
        SampleFormat::I24 => make_out::<I24>(device, config, cons, err_flag, &context),
        SampleFormat::I32 => make_out::<i32>(device, config, cons, err_flag, &context),
        SampleFormat::I8 => make_out::<i8>(device, config, cons, err_flag, &context),
        SampleFormat::U8 => make_out::<u8>(device, config, cons, err_flag, &context),
        SampleFormat::U16 => make_out::<u16>(device, config, cons, err_flag, &context),
        other => Err(format!(
            "{context} : format d'échantillon non supporté ({other:?})."
        )),
    }
}

/// Callback temps réel d'entrée : zéro allocation, zéro mutex, zéro appel Tauri.
/// Mixe directement vers mono `f32` et pousse dans le ringbuf SPSC sans verrou.
fn make_in<T>(
    device: &Device,
    config: StreamConfig,
    mut prod: HeapProd<f32>,
    err_flag: Arc<AtomicU8>,
    context: &str,
) -> Result<Stream, String>
where
    T: SizedSample,
    f32: cpal::FromSample<T>,
{
    let channels = usize::from(config.channels.max(1));
    let inv_channels = 1.0_f32 / channels as f32;

    device
        .build_input_stream(
            config,
            move |data: &[T], _info| {
                for frame in data.chunks_exact(channels) {
                    let mut sum = 0.0_f32;
                    for &sample in frame {
                        sum += sample.to_sample::<f32>();
                    }
                    let mono = (sum * inv_channels).clamp(-1.0, 1.0);
                    let _ = prod.try_push(mono);
                }
            },
            move |err| {
                let code = classify_stream_error(&err);
                if code != STREAM_ERR_NONE {
                    err_flag.store(code, Ordering::Release);
                }
            },
            None,
        )
        .map_err(|err| format_cpal_error(context, &err))
}

/// Callback temps réel de sortie : zéro allocation, zéro mutex, zéro appel Tauri.
/// Consomme le ringbuf SPSC mono `f32` et duplique sur tous les canaux matériels.
fn make_out<T>(
    device: &Device,
    config: StreamConfig,
    mut cons: HeapCons<f32>,
    err_flag: Arc<AtomicU8>,
    context: &str,
) -> Result<Stream, String>
where
    T: SizedSample + cpal::FromSample<f32>,
{
    let channels = usize::from(config.channels.max(1));

    device
        .build_output_stream(
            config,
            move |data: &mut [T], _info| {
                for frame in data.chunks_exact_mut(channels) {
                    let mono = cons.try_pop().unwrap_or(0.0_f32);
                    let converted = mono.to_sample::<T>();
                    for slot in frame.iter_mut() {
                        *slot = converted;
                    }
                }
            },
            move |err| {
                let code = classify_stream_error(&err);
                if code != STREAM_ERR_NONE {
                    err_flag.store(code, Ordering::Release);
                }
            },
            None,
        )
        .map_err(|err| format_cpal_error(context, &err))
}
