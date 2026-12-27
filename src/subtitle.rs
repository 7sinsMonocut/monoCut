//! Safe SRT and WebVTT interchange for timed text cues.
use crate::project::TextCue;

pub fn parse(input: &str) -> Result<Vec<TextCue>, String> {
    let input = input.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let mut cues = Vec::new();
    for block in input.split("\n\n") {
        let lines: Vec<_> = block
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .collect();
        if lines.is_empty() || lines[0].starts_with("WEBVTT") || lines[0].starts_with("NOTE") {
            continue;
        }
        let Some((time_index, timing)) = lines
            .iter()
            .enumerate()
            .find(|(_, line)| line.contains("-->"))
        else {
            continue;
        };
        let mut times = timing.split("-->");
        let start_ms = parse_time(times.next().unwrap_or_default().trim())?;
        let end_ms = parse_time(
            times
                .next()
                .unwrap_or_default()
                .split_whitespace()
                .next()
                .unwrap_or_default(),
        )?;
        let text = lines[time_index + 1..].join("\n");
        if text.trim().is_empty() {
            continue;
        }
        cues.push(TextCue {
            id: crate::project::fresh_id("cue"),
            text,
            start_ms,
            end_ms,
            kind: "subtitle".into(),
            font_size: 32,
            font_family: "sans-serif".into(),
        });
    }
    if cues.is_empty() {
        return Err("No timed subtitle cues were found.".into());
    }
    Ok(cues)
}

fn parse_time(value: &str) -> Result<u64, String> {
    let value = value.replace(',', ".");
    let parts: Vec<_> = value.split(':').collect();
    if parts.len() != 3 {
        return Err(format!("Invalid subtitle time: {value}"));
    }
    let seconds: Vec<_> = parts[2].split('.').collect();
    if seconds.len() != 2 {
        return Err(format!("Invalid subtitle time: {value}"));
    }
    let h = parts[0]
        .parse::<u64>()
        .map_err(|_| "Invalid subtitle hour.")?;
    let m = parts[1]
        .parse::<u64>()
        .map_err(|_| "Invalid subtitle minute.")?;
    let s = seconds[0]
        .parse::<u64>()
        .map_err(|_| "Invalid subtitle second.")?;
    let fraction = seconds[1].as_bytes();
    if fraction.is_empty() || !fraction.iter().all(u8::is_ascii_digit) {
        return Err("Invalid subtitle fraction.".into());
    }
    let digits = fraction
        .iter()
        .take(3)
        .fold(0u64, |value, digit| value * 10 + u64::from(digit - b'0'));
    let ms = match fraction.len().min(3) {
        1 => digits * 100,
        2 => digits * 10,
        _ => digits,
    };
    if m >= 60 || s >= 60 {
        return Err(format!("Invalid subtitle time: {value}"));
    }
    h.checked_mul(3_600_000)
        .and_then(|x| x.checked_add(m * 60_000))
        .and_then(|x| x.checked_add(s * 1000 + ms))
        .ok_or_else(|| "Subtitle time is too large.".into())
}

fn timestamp(ms: u64, separator: char) -> String {
    format!(
        "{:02}:{:02}:{:02}{}{:03}",
        ms / 3_600_000,
        ms / 60_000 % 60,
        ms / 1000 % 60,
        separator,
        ms % 1000
    )
}

pub fn export_srt(cues: &[TextCue]) -> String {
    cues.iter()
        .enumerate()
        .map(|(i, cue)| {
            format!(
                "{}\n{} --> {}\n{}\n",
                i + 1,
                timestamp(cue.start_ms, ','),
                timestamp(cue.end_ms, ','),
                cue.text
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn export_vtt(cues: &[TextCue]) -> String {
    format!(
        "WEBVTT\n\n{}",
        cues.iter()
            .map(|cue| format!(
                "{} --> {}\n{}\n",
                timestamp(cue.start_ms, '.'),
                timestamp(cue.end_ms, '.'),
                cue.text
            ))
            .collect::<Vec<_>>()
            .join("\n")
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn srt_and_vtt_roundtrip_timing_and_unicode_text() {
        let cues = parse("WEBVTT\n\n00:00:01.250 --> 00:00:03.500\nHello\nবাংলা\n").unwrap();
        assert_eq!(cues[0].start_ms, 1250);
        assert_eq!(cues[0].text, "Hello\nবাংলা");
        let vtt = parse(&export_vtt(&cues)).unwrap();
        assert_eq!(vtt[0].end_ms, 3500);
        let srt = parse(&export_srt(&cues)).unwrap();
        assert_eq!(srt[0].text, cues[0].text);
    }

    #[test]
    fn rejects_bad_timing_and_empty_files() {
        assert!(parse("no cues here").is_err());
        assert!(parse("1\n00:90:00,000 --> 00:00:01,000\ntext").is_err());
    }
}
