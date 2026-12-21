use std::str::FromStr;

use cpal::traits::{DeviceTrait, HostTrait};
use cpal::{Device, DeviceId, ErrorKind, Host};

use super::types::{AudioDeviceInfo, AudioDeviceKind, AudioDevicesResponse};

pub fn list_devices() -> Result<AudioDevicesResponse, String> {
    let host = cpal::default_host();
    let default_input_id = host
        .default_input_device()
        .and_then(|d| d.id().ok())
        .map(|id| id.to_string());
    let default_output_id = host
        .default_output_device()
        .and_then(|d| d.id().ok())
        .map(|id| id.to_string());

    let inputs = collect_devices(
        host.input_devices()
            .map_err(|err| format_cpal_error("Énumération des microphones", &err))?,
        default_input_id.as_deref(),
        AudioDeviceKind::Input,
    );

    let outputs = collect_devices(
        host.output_devices()
            .map_err(|err| format_cpal_error("Énumération des sorties audio", &err))?,
        default_output_id.as_deref(),
        AudioDeviceKind::Output,
    );

    Ok(AudioDevicesResponse { inputs, outputs })
}

fn collect_devices<I>(
    iter: I,
    default_id: Option<&str>,
    kind: AudioDeviceKind,
) -> Vec<AudioDeviceInfo>
where
    I: Iterator<Item = Device>,
{
    let mut result = Vec::new();
    let mut index = 1_usize;

    for device in iter {
        let name = device_display_name(&device, kind, index);
        let id = device
            .id()
            .map(|id| id.to_string())
            .unwrap_or_else(|_| name.clone());
        let is_default = default_id.is_some_and(|def| def == id);

        result.push(AudioDeviceInfo {
            id,
            name,
            is_default,
            kind,
        });
        index += 1;
    }

    result
}

pub fn device_display_name(device: &Device, kind: AudioDeviceKind, fallback_index: usize) -> String {
    if let Ok(desc) = device.description() {
        let trimmed = desc.name().trim();
        if !trimmed.is_empty() {
            return trimmed.to_owned();
        }
    }
    let fallback = device.to_string();
    let trimmed = fallback.trim();
    if !trimmed.is_empty() {
        return trimmed.to_owned();
    }
    match kind {
        AudioDeviceKind::Input => format!("Microphone {fallback_index}"),
        AudioDeviceKind::Output => format!("Sortie audio {fallback_index}"),
    }
}

pub fn resolve_input_device(host: &Host, requested_id: Option<&str>) -> Result<Device, String> {
    if let Some(id_str) = requested_id.filter(|s| !s.is_empty() && *s != "default") {
        if let Some(device) = find_device_by_id(host, id_str, true) {
            return Ok(device);
        }
        return Err(format!(
            "Microphone introuvable (identifiant : {id_str}). Il a peut-être été débranché."
        ));
    }

    host.default_input_device().ok_or_else(|| {
        "Aucun microphone par défaut détecté sur ce système.".to_owned()
    })
}

pub fn resolve_output_device(host: &Host, requested_id: Option<&str>) -> Result<Device, String> {
    if let Some(id_str) = requested_id.filter(|s| !s.is_empty() && *s != "default") {
        if let Some(device) = find_device_by_id(host, id_str, false) {
            return Ok(device);
        }
        return Err(format!(
            "Sortie audio introuvable (identifiant : {id_str}). Elle a peut-être été débranchée."
        ));
    }

    host.default_output_device().ok_or_else(|| {
        "Aucune sortie audio par défaut détectée sur ce système.".to_owned()
    })
}

fn find_device_by_id(host: &Host, raw_id: &str, is_input: bool) -> Option<Device> {
    if let Ok(parsed_id) = DeviceId::from_str(raw_id) {
        if let Some(device) = host.device_by_id(&parsed_id) {
            let valid = if is_input {
                device.supports_input()
            } else {
                device.supports_output()
            };
            if valid {
                return Some(device);
            }
        }
    }

    let iter_ok = if is_input {
        host.input_devices()
            .ok()?
            .find(|d| d.id().ok().is_some_and(|id| id.to_string() == raw_id) || d.to_string() == raw_id)
    } else {
        host.output_devices()
            .ok()?
            .find(|d| d.id().ok().is_some_and(|id| id.to_string() == raw_id) || d.to_string() == raw_id)
    };
    iter_ok
}

pub fn format_cpal_error(context: &str, err: &cpal::Error) -> String {
    match err.kind() {
        ErrorKind::PermissionDenied => format!(
            "{context} : accès au microphone refusé par le système. Vérifiez les permissions de confidentialité ({err})."
        ),
        ErrorKind::DeviceNotAvailable => format!(
            "{context} : périphérique audio indisponible ou débranché ({err})."
        ),
        ErrorKind::DeviceBusy => format!(
            "{context} : périphérique audio déjà occupé par une autre application ({err})."
        ),
        ErrorKind::UnsupportedConfig => format!(
            "{context} : format audio non supporté par ce périphérique ({err})."
        ),
        ErrorKind::HostUnavailable => format!(
            "{context} : serveur audio système inaccessible ({err})."
        ),
        _ => format!("{context} : {err}"),
    }
}
