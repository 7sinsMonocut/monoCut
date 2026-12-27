//! Procedural 6-second sample. See docs/development.md for the encoder command.
use std::io::{self, Write};
const W: usize = 960;
const H: usize = 540;

fn noise(x: f64) -> f64 {
    let n = x.floor();
    let t = x - n;
    let hash = |i: f64| ((i * 71.738).sin() * 9521.43).abs().fract() - 0.5;
    hash(n) + (hash(n + 1.) - hash(n)) * t * t * (3. - 2. * t)
}

fn ridge(x: f64, seed: f64) -> f64 {
    (0..10)
        .map(|i| {
            let f = 2f64.powi(i);
            noise(x * f + seed) / f.powf(0.84)
        })
        .sum()
}

fn main() -> io::Result<()> {
    let mut out = io::stdout().lock();
    for n in 0..144 {
        let t = n as f64 / 144.;
        let mut frame = vec![0u8; W * H];
        for x in 0..W {
            let u = x as f64 / W as f64;
            let moon = (u - 0.697 + t * 0.012) * W as f64;
            let mountains: Vec<_> = (0..8)
                .map(|i| {
                    let k = i as f64;
                    let p = u + t * (0.01 + 0.0016 * k * k);
                    0.44 + k * 0.052 - (p - 0.644).abs() * 0.39
                        + ridge(p * 3.7 + k, k * 42.3 + 478.) * (0.29 - k * 0.019)
                })
                .collect();
            for y in 0..398 {
                let v = y as f64 / H as f64;
                let d = moon.hypot(y as f64 - 152. + t * 9.);
                let mut c = (61. + v * 290. + 92. * (-d / 145.).exp()).min(231.);
                if d < 46. {
                    c = 250.;
                }
                for (i, &line) in mountains.iter().enumerate() {
                    if v >= line {
                        let k = i as f64;
                        c = 151. - k * 20.5 + (v - line).min(0.24) * (349. - k * 47.);
                    }
                }
                frame[y * W + x] = c as u8;
            }
        }
        for y in 398..H {
            let depth = (y - 398) as f64 / 142.;
            for x in 0..W {
                let u = x as f64;
                let v = y as f64;
                let wave =
                    noise(v * 15.7 + u * 0.039 + t * 3.0) + noise(v * 0.5 + t * 5. - u * 0.005);
                let h = (397. - depth * 257. + wave * (6. + depth * 68.)).clamp(1., 397.) as usize;
                let reflection = frame[h * W + x] as f64;
                frame[y * W + x] = (reflection * 0.61 + 71. - depth * 49. + wave * 14.) as u8;
            }
        }
        for i in 0..7 {
            let a = i as f64;
            let center = (t * 303. + 316. + 119. * noise(a * 32.)) as i32;
            let altitude = (119. - t * 47. + noise(a * 12.) * 64.) as i32;
            for dx in -7i32..=7 {
                let d = dx.abs() as f64;
                let y = altitude
                    + ((a * 2. + t * 68.).sin() * d * 0.68 + (d - 3.).powi(2) * 0.12) as i32;
                frame[y as usize * W + (center + dx) as usize] = 23;
            }
        }
        out.write_all(&frame)?;
    }
    Ok(())
}
