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
            position_x: 50,
            position_y: 84,
            max_width: 90,
            alignment: "center".into(),
            color: "#ffffff".into(),
            outline: true,
            background: false,
            look: serde_json::Value::Null,
        });
    }
    if cues.is_empty() {
        return Err("No timed subtitle cues were found.".into());
    }
    Ok(cues)
}

/// Read any supported text file by its name.
pub fn read(name: &str, input: &str) -> Result<Vec<TextCue>, String> {
    let name = name.to_lowercase();
    if name.ends_with(".txt") {
        parse_plain_text(input)
    } else if name.ends_with(".lrc") {
        parse_lrc(input)
    } else if name.ends_with(".ass") || name.ends_with(".ssa") {
        parse_ass(input)
    } else {
        parse(input)
    }
}

pub fn export(cues: &[TextCue], format: &str) -> String {
    match format {
        "vtt" => export_vtt(cues),
        "lrc" => export_lrc(cues),
        "ass" => export_ass(cues),
        _ => export_srt(cues),
    }
}

fn subtitle(text: String, start_ms: u64, end_ms: u64) -> TextCue {
    TextCue {
        id: crate::project::fresh_id("cue"),
        text,
        start_ms,
        end_ms,
        kind: "subtitle".into(),
        font_size: 32,
        font_family: "sans-serif".into(),
        position_x: 50,
        position_y: 84,
        max_width: 90,
        alignment: "center".into(),
        color: "#ffffff".into(),
        outline: true,
        background: false,
        look: serde_json::Value::Null,
    }
}

/// `mm:ss`, `mm:ss.xx` or `h:mm:ss.xx`.
fn loose_time(value: &str) -> Option<u64> {
    let mut total = 0.;
    let parts: Vec<_> = value.trim().split(':').collect();
    if !(2..=3).contains(&parts.len()) {
        return None;
    }
    for part in parts {
        let n: f64 = part.replace(',', ".").parse().ok()?;
        if !(0. ..1e6).contains(&n) {
            return None;
        }
        total = total * 60. + n;
    }
    Some((total * 1000.).round() as u64)
}

/// Timed lyrics. Lines may carry several times; word times are dropped.
pub fn parse_lrc(input: &str) -> Result<Vec<TextCue>, String> {
    let mut lines: Vec<(u64, String)> = vec![];
    let mut shift = 0i64;
    for line in input.trim_start_matches('\u{feff}').lines() {
        let mut rest = line.trim();
        let mut times = vec![];
        while let Some((tag, after)) = rest.strip_prefix('[').and_then(|r| r.split_once(']')) {
            if let Some(ms) = loose_time(tag) {
                times.push(ms);
            } else if let Some(ms) = tag.to_lowercase().strip_prefix("offset:") {
                shift = ms.trim().parse().unwrap_or(0);
            } else {
                break;
            }
            rest = after.trim_start();
        }
        let mut text = String::new();
        for (i, part) in rest.split('<').enumerate() {
            match part.split_once('>') {
                Some((tag, after)) if i > 0 && loose_time(tag).is_some() => text.push_str(after),
                _ if i > 0 => {
                    text.push('<');
                    text.push_str(part);
                }
                _ => text.push_str(part),
            }
        }
        let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
        lines.extend(times.into_iter().map(|t| (t.saturating_add_signed(-shift), text.clone())));
    }
    lines.sort_by_key(|(t, _)| *t);
    let cues: Vec<_> = lines
        .iter()
        .enumerate()
        .filter(|(_, (_, text))| !text.is_empty())
        .map(|(i, (start, text))| {
            // An empty timed line ends the one before it.
            let next = lines[i + 1..].iter().map(|l| l.0).find(|t| t > start);
            let end = next.unwrap_or(start + 4000).min(start + 8000);
            subtitle(text.clone(), *start, end)
        })
        .collect();
    if cues.is_empty() {
        return Err("No timed lyrics were found.".into());
    }
    Ok(cues)
}

/// Dialogue text and timing from ASS or SSA. Styling is left to the editor.
pub fn parse_ass(input: &str) -> Result<Vec<TextCue>, String> {
    let mut fields: Vec<String> = vec![];
    let mut cues = vec![];
    let mut events = false;
    for line in input.trim_start_matches('\u{feff}').lines().map(str::trim) {
        if line.starts_with('[') {
            events = line.eq_ignore_ascii_case("[events]");
        } else if let Some(format) = line.strip_prefix("Format:").filter(|_| events) {
            fields = format.split(',').map(|f| f.trim().to_lowercase()).collect();
        } else if let Some(data) = line.strip_prefix("Dialogue:").filter(|_| events) {
            let column = |name| fields.iter().position(|f| f == name);
            let (Some(a), Some(b), Some(t)) = (column("start"), column("end"), column("text")) else {
                return Err("This ASS file has no usable event format.".into());
            };
            let values: Vec<_> = data.splitn(fields.len(), ',').collect();
            let get = |i: usize| values.get(i).copied().unwrap_or_default();
            let (Some(start), Some(end)) = (loose_time(get(a)), loose_time(get(b))) else {
                continue;
            };
            let mut text = String::new();
            let mut depth = 0;
            for c in get(t).chars() {
                match c {
                    '{' => depth += 1,
                    '}' if depth > 0 => depth -= 1,
                    _ if depth == 0 => text.push(c),
                    _ => {}
                }
            }
            let text = text.replace("\\N", "\n").replace("\\n", "\n").replace("\\h", " ");
            if end > start && !text.trim().is_empty() {
                cues.push(subtitle(text.trim().into(), start, end));
            }
        }
    }
    if cues.is_empty() {
        return Err("No timed subtitle cues were found.".into());
    }
    cues.sort_by_key(|c| c.start_ms);
    Ok(cues)
}

pub fn export_lrc(cues: &[TextCue]) -> String {
    let mut cues: Vec<_> = cues.iter().collect();
    cues.sort_by_key(|c| c.start_ms);
    let stamp = |ms: u64| format!("[{:02}:{:02}.{:02}]", ms / 60_000, ms / 1000 % 60, ms / 10 % 100);
    let mut out = String::new();
    for (i, cue) in cues.iter().enumerate() {
        let text = cue.text.split_whitespace().collect::<Vec<_>>().join(" ");
        out += &format!("{}{}\n", stamp(cue.start_ms), text);
        if cues.get(i + 1).is_none_or(|next| next.start_ms > cue.end_ms + 200) {
            out += &format!("{}\n", stamp(cue.end_ms));
        }
    }
    out
}

pub fn export_ass(cues: &[TextCue]) -> String {
    let stamp = |ms: u64| {
        format!("{}:{:02}:{:02}.{:02}", ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms / 10 % 100)
    };
    let mut out = String::from(
        "[Script Info]\nScriptType: v4.00+\nPlayResX: 960\nPlayResY: 540\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,32,&H00FFFFFF,&H00000000,&H80000000,-1,1,2,0,2,48,48,36,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n",
    );
    for cue in cues {
        let text = cue.text.replace(['{', '}'], "").replace('\n', "\\N");
        out += &format!("Dialogue: 0,{},{},Default,,0,0,0,,{text}\n", stamp(cue.start_ms), stamp(cue.end_ms));
    }
    out
}

/// Convert a plain UTF-8 script to untimed cues, three seconds per nonempty line.
pub fn parse_plain_text(input: &str) -> Result<Vec<TextCue>, String> {
    let lines:Vec<_>=input.lines().map(str::trim).filter(|line|!line.is_empty()).collect();
    if lines.is_empty(){return Err("The text file has no nonempty lines.".into());}
    if lines.len()>100_000{return Err("The text file contains too many lines.".into());}
    Ok(lines.into_iter().enumerate().map(|(index,line)|TextCue{
        id:crate::project::fresh_id(&format!("txt-{index}")),text:line.chars().take(10_000).collect(),start_ms:index as u64*3000,end_ms:(index as u64+1)*3000,
        kind:"subtitle".into(),font_size:32,font_family:"sans-serif".into(),position_x:50,position_y:84,max_width:90,
        alignment:"center".into(),color:"#ffffff".into(),outline:true,background:false,look:serde_json::Value::Null}).collect())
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
    fn lyrics_keep_repeats_gaps_and_offsets() {
        let cues = read("a.LRC", "[ti:Song]\n[offset:100]\n[00:01.10][00:09.10]Again <00:01.50>and again\n[00:03.10]\n[00:05.1]বাংলা\n").unwrap();
        let times: Vec<_> = cues.iter().map(|c| (c.start_ms, c.end_ms)).collect();
        assert_eq!(times, [(1000, 3000), (5000, 9000), (9000, 13000)]);
        assert_eq!(cues[0].text, "Again and again");
        let back = parse_lrc(&export_lrc(&cues)).unwrap();
        assert_eq!(back.iter().map(|c| c.start_ms).collect::<Vec<_>>(), [1000, 5000, 9000]);
        assert_eq!(back[0].end_ms, 3000);
        assert!(parse_lrc("plain words").is_err());
    }

    #[test]
    fn ass_roundtrip_keeps_lines_commas_and_drops_tags() {
        let cues = parse("1\n00:00:01,250 --> 00:00:03,500\nHello, you\nthere\n").unwrap();
        let text = export_ass(&cues).replace(",,Hello", ",,{\\i1}Hello");
        let back = read("x.ass", &text).unwrap();
        assert_eq!((back[0].start_ms, back[0].end_ms), (1250, 3500));
        assert_eq!(back[0].text, "Hello, you\nthere");
    }

    #[test]
    fn rejects_bad_timing_and_empty_files() {
        assert!(parse("no cues here").is_err());
        assert!(parse("1\n00:90:00,000 --> 00:00:01,000\ntext").is_err());
    }
}
