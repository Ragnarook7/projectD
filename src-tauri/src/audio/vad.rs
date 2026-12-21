use std::time::{Duration, Instant};

use super::types::MIN_DBFS;

/// Durée de maintien de l'état de parole après redescente sous le seuil (anti-clignotement).
const SPEAKING_HOLD: Duration = Duration::from_millis(240);

#[derive(Debug, Clone, Copy)]
pub struct VadMetrics {
    pub rms: f32,
    pub dbfs: f32,
    pub is_speaking: bool,
}

#[derive(Debug, Default)]
pub struct VadProcessor {
    last_active_at: Option<Instant>,
}

impl VadProcessor {
    pub fn new() -> Self {
        Self {
            last_active_at: None,
        }
    }

    /// Calcule RMS (linéaire `0..1`), dBFS et état de parole sur un bloc PCM mono `f32`.
    /// Force `is_speaking = false` quand `muted` ou `deafened` est actif.
    pub fn evaluate(
        &mut self,
        pcm: &[f32],
        threshold: f32,
        muted: bool,
        deafened: bool,
        now: Instant,
    ) -> VadMetrics {
        let rms = compute_rms(pcm);
        let dbfs = rms_to_dbfs(rms);

        if muted || deafened {
            self.last_active_at = None;
            return VadMetrics {
                rms,
                dbfs,
                is_speaking: false,
            };
        }

        let safe_threshold = threshold.clamp(0.0005, 1.0);
        let is_speaking = if rms >= safe_threshold {
            self.last_active_at = Some(now);
            true
        } else if let Some(last) = self.last_active_at {
            if now.duration_since(last) < SPEAKING_HOLD {
                true
            } else {
                self.last_active_at = None;
                false
            }
        } else {
            false
        };

        VadMetrics {
            rms,
            dbfs,
            is_speaking,
        }
    }
}

pub fn compute_rms(pcm: &[f32]) -> f32 {
    if pcm.is_empty() {
        return 0.0;
    }
    let mut sum_sq = 0.0_f64;
    for &sample in pcm {
        let s = sample as f64;
        sum_sq += s * s;
    }
    (sum_sq / pcm.len() as f64).sqrt().clamp(0.0, 1.0) as f32
}

pub fn rms_to_dbfs(rms: f32) -> f32 {
    if rms <= 1e-6 {
        return MIN_DBFS;
    }
    (20.0 * rms.log10()).clamp(MIN_DBFS, 0.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn silence_returns_min_dbfs() {
        let mut vad = VadProcessor::new();
        let m = vad.evaluate(&[0.0; 960], 0.02, false, false, Instant::now());
        assert_eq!(m.rms, 0.0);
        assert_eq!(m.dbfs, MIN_DBFS);
        assert!(!m.is_speaking);
    }

    #[test]
    fn muted_or_deafened_forces_not_speaking() {
        let mut vad = VadProcessor::new();
        let loud = [0.5_f32; 960];
        let now = Instant::now();
        assert!(!vad.evaluate(&loud, 0.02, true, false, now).is_speaking);
        assert!(!vad.evaluate(&loud, 0.02, false, true, now).is_speaking);
        assert!(vad.evaluate(&loud, 0.02, false, false, now).is_speaking);
        assert!(!vad.evaluate(&loud, 0.02, true, false, now).is_speaking);
    }

    #[test]
    fn hold_keeps_speaking_briefly_then_releases() {
        let mut vad = VadProcessor::new();
        let t0 = Instant::now();
        assert!(vad.evaluate(&[0.2; 960], 0.05, false, false, t0).is_speaking);
        assert!(
            vad.evaluate(&[0.0; 960], 0.05, false, false, t0 + Duration::from_millis(120))
                .is_speaking
        );
        assert!(
            !vad.evaluate(&[0.0; 960], 0.05, false, false, t0 + Duration::from_millis(260))
                .is_speaking
        );
    }
}
