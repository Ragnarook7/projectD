use opusic_c::{Application, Bitrate, Channels, Decoder, Encoder, InbandFec, SampleRate, Signal};

use super::types::{
    FRAME_SAMPLES_20MS, MAX_OPUS_PACKET_BYTES, OPUS_BITRATE_BPS, OPUS_PACKET_LOSS_PERCENT,
};

/// Encodeur / décodeur Opus mono 48 kHz (trames de 20 ms, débit voix 64 kbps, FEC in-band).
pub struct OpusVoiceCodec {
    encoder: Encoder,
    decoder: Decoder,
    packet_buf: [u8; MAX_OPUS_PACKET_BYTES],
}

impl OpusVoiceCodec {
    pub fn new(enable_fec: bool, enable_dtx: bool) -> Result<Self, String> {
        let mut encoder = Encoder::new(Channels::Mono, SampleRate::Hz48000, Application::Voip)
            .map_err(|err| format!("Initialisation encodeur Opus échouée : {}", err.message()))?;

        encoder
            .set_bitrate(Bitrate::Value(OPUS_BITRATE_BPS))
            .map_err(|err| format!("Configuration débit Opus échouée : {}", err.message()))?;
        encoder
            .set_signal(Signal::Voice)
            .map_err(|err| format!("Configuration mode voix Opus échouée : {}", err.message()))?;
        encoder
            .set_dtx(enable_dtx)
            .map_err(|err| format!("Configuration DTX Opus échouée : {}", err.message()))?;

        if enable_fec {
            encoder
                .set_inband_fec(InbandFec::Mode1)
                .map_err(|err| format!("Configuration FEC Opus échouée : {}", err.message()))?;
            encoder
                .set_packet_loss(OPUS_PACKET_LOSS_PERCENT as u8)
                .map_err(|err| {
                    format!(
                        "Configuration perte paquet FEC Opus échouée : {}",
                        err.message()
                    )
                })?;
        } else {
            encoder
                .set_inband_fec(InbandFec::Off)
                .map_err(|err| format!("Désactivation FEC Opus échouée : {}", err.message()))?;
        }

        let decoder = Decoder::new(Channels::Mono, SampleRate::Hz48000)
            .map_err(|err| format!("Initialisation décodeur Opus échouée : {}", err.message()))?;

        Ok(Self {
            encoder,
            decoder,
            packet_buf: [0u8; MAX_OPUS_PACKET_BYTES],
        })
    }

    /// Encode une trame mono de 960 échantillons (20 ms @ 48 kHz) et retourne la tranche encodée.
    pub fn encode_frame(&mut self, pcm_960: &[f32]) -> Result<&[u8], String> {
        if pcm_960.len() != FRAME_SAMPLES_20MS {
            return Err(format!(
                "Taille de trame Opus invalide : {} échantillons (attendu : {FRAME_SAMPLES_20MS}).",
                pcm_960.len()
            ));
        }

        let written = self
            .encoder
            .encode_float_to_slice(pcm_960, &mut self.packet_buf)
            .map_err(|err| format!("Encodage Opus échoué : {}", err.message()))?;

        Ok(&self.packet_buf[..written])
    }

    /// Décode un paquet Opus vers `out_pcm_960` (longueur >= 960).
    /// Utilisé à l'étape 2 pour le flux WebRTC P2P distant.
    #[allow(dead_code)]
    pub fn decode_frame(
        &mut self,
        packet: &[u8],
        out_pcm_960: &mut [f32],
        decode_fec: bool,
    ) -> Result<usize, String> {
        if out_pcm_960.len() < FRAME_SAMPLES_20MS {
            return Err("Buffer de sortie Opus trop petit.".to_owned());
        }
        self.decoder
            .decode_float_to_slice(packet, out_pcm_960, decode_fec)
            .map_err(|err| format!("Décodage Opus échoué : {}", err.message()))
    }

    /// Encode puis décode immédiatement la trame en boucle locale (validation codec + latence).
    pub fn roundtrip_frame(&mut self, input_960: &[f32], output_960: &mut [f32]) -> Result<usize, String> {
        let len = {
            let packet = self.encode_frame(input_960)?;
            packet.len()
        };
        let packet_copy = &self.packet_buf[..len];
        self.decoder
            .decode_float_to_slice(packet_copy, output_960, false)
            .map_err(|err| format!("Décodage Opus échoué : {}", err.message()))
    }
}
