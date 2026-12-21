use std::f64::consts::PI;

/// Filtre passe-bas biquad Butterworth d'ordre 2 (anti-aliasing en sous-échantillonnage).
#[derive(Debug, Clone)]
struct BiquadLowPass {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    z1: f32,
    z2: f32,
}

impl BiquadLowPass {
    fn new(sample_rate: f64, cutoff_hz: f64) -> Self {
        let clamped_cutoff = cutoff_hz.clamp(20.0, sample_rate * 0.49);
        let omega = 2.0 * PI * clamped_cutoff / sample_rate;
        let sin_w = omega.sin();
        let cos_w = omega.cos();
        let q = std::f64::consts::FRAC_1_SQRT_2;
        let alpha = sin_w / (2.0 * q);

        let a0 = 1.0 + alpha;
        let b0 = ((1.0 - cos_w) * 0.5 / a0) as f32;
        let b1 = ((1.0 - cos_w) / a0) as f32;
        let b2 = b0;
        let a1 = (-2.0 * cos_w / a0) as f32;
        let a2 = ((1.0 - alpha) / a0) as f32;

        Self {
            b0,
            b1,
            b2,
            a1,
            a2,
            z1: 0.0,
            z2: 0.0,
        }
    }

    #[inline]
    fn process_sample(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

/// Rééchantillonneur mono continu sans allocation en régime permanent.
///
/// - Bypass exact lorsque `src_rate == dst_rate`.
/// - Filtre passe-bas Butterworth d'ordre 2 actif uniquement en sous-échantillonnage.
/// - Interpolation cubique Hermite (Catmull-Rom) à 4 points avec historique inter-blocs.
#[derive(Debug, Clone)]
pub struct MonoResampler {
    src_rate: u32,
    dst_rate: u32,
    step: f64,
    phase: f64,
    history: [f32; 4],
    low_pass: Option<BiquadLowPass>,
}

impl MonoResampler {
    pub fn new(src_rate: u32, dst_rate: u32) -> Result<Self, String> {
        if src_rate == 0 || dst_rate == 0 {
            return Err(format!(
                "Fréquence d'échantillonnage invalide ({src_rate} Hz -> {dst_rate} Hz)."
            ));
        }

        let low_pass = if src_rate > dst_rate {
            Some(BiquadLowPass::new(src_rate as f64, dst_rate as f64 * 0.45))
        } else {
            None
        };

        Ok(Self {
            src_rate,
            dst_rate,
            step: src_rate as f64 / dst_rate as f64,
            phase: 0.0,
            history: [0.0; 4],
            low_pass,
        })
    }

    /// Convertit un bloc d'échantillons mono et ajoute le résultat dans `out`.
    pub fn process(&mut self, input: &[f32], out: &mut Vec<f32>) {
        if input.is_empty() {
            return;
        }
        if self.src_rate == self.dst_rate {
            out.extend_from_slice(input);
            return;
        }

        let mut prev_pos: isize = -1;
        for &raw_sample in input {
            let sample = match &mut self.low_pass {
                Some(filter) => filter.process_sample(raw_sample),
                None => raw_sample,
            };
            self.history[0] = self.history[1];
            self.history[1] = self.history[2];
            self.history[2] = self.history[3];
            self.history[3] = sample;

            prev_pos += 1;
            while self.phase <= prev_pos as f64 {
                let offset = prev_pos as f64 - self.phase;
                let frac = (1.0 - offset).clamp(0.0, 1.0) as f32;
                let interpolated = if offset <= 1.0 {
                    hermite(
                        self.history[0],
                        self.history[1],
                        self.history[2],
                        self.history[3],
                        frac,
                    )
                } else {
                    self.history[1]
                };
                out.push(interpolated);
                self.phase += self.step;
            }
        }

        self.phase -= input.len() as f64;
    }
}

#[inline]
fn hermite(y0: f32, y1: f32, y2: f32, y3: f32, t: f32) -> f32 {
    let c0 = y1;
    let c1 = 0.5 * (y2 - y0);
    let c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
    let c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
    ((c3 * t + c2) * t + c1) * t + c0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bypass_preserves_exact_samples() {
        let mut r = MonoResampler::new(48_000, 48_000).unwrap();
        let input = [0.1_f32, -0.25, 0.5, -0.75];
        let mut out = Vec::new();
        r.process(&input, &mut out);
        assert_eq!(out, input);
    }

    #[test]
    fn resamples_44100_to_48000_expected_length() {
        let mut r = MonoResampler::new(44_100, 48_000).unwrap();
        let input: Vec<f32> = (0..44_100)
            .map(|i| (2.0 * PI * 440.0 * i as f64 / 44_100.0).sin() as f32)
            .collect();
        let mut out = Vec::new();
        for chunk in input.chunks(512) {
            r.process(chunk, &mut out);
        }
        let diff = (out.len() as isize - 48_000).abs();
        assert!(diff <= 2, "unexpected length {} vs 48000", out.len());
    }

    #[test]
    fn downsamples_96000_to_48000_expected_length() {
        let mut r = MonoResampler::new(96_000, 48_000).unwrap();
        let input: Vec<f32> = (0..96_000)
            .map(|i| (2.0 * PI * 440.0 * i as f64 / 96_000.0).sin() as f32)
            .collect();
        let mut out = Vec::new();
        for chunk in input.chunks(1024) {
            r.process(chunk, &mut out);
        }
        let diff = (out.len() as isize - 48_000).abs();
        assert!(diff <= 2, "unexpected length {} vs 48000", out.len());
    }
}
