//! Transactional command boundary shared by UI and future external agent adapters.
use crate::project::{Clip, Project};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Command {
    Trim {
        clip_id: String,
        in_ms: u64,
        out_ms: u64,
    },
    Split {
        clip_id: String,
        offset_ms: u64,
        right_clip_id: String,
    },
    Duplicate {
        clip_id: String,
        new_clip_id: String,
    },
    SetMute {
        clip_id: String,
        muted: bool,
    },
    Move {
        clip_id: String,
        index: usize,
    },
    Remove {
        clip_id: String,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Batch {
    pub api_version: u32,
    pub project_id: String,
    pub base_revision: u64,
    pub request_id: String,
    pub commands: Vec<Command>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub request_id: String,
    pub project_id: String,
    pub base_revision: u64,
    pub command_count: usize,
    pub changed_clip_ids: Vec<String>,
    pub duration_ms: u64,
    pub errors: Vec<String>,
}

#[derive(Default)]
pub struct AgentControl {
    past: Vec<Project>,
    requests: HashMap<String, (String, Preview)>,
}

impl AgentControl {
    pub fn inspect(&self, p: &Project) -> Result<String, String> {
        p.validate()?;
        serde_json::to_string(&serde_json::json!({
            "apiVersion":1,"projectId":p.project_id,"revision":p.revision,
            "title":p.title,"durationMs":p.duration_ms(),
            "assets":p.assets.iter().map(|a|serde_json::json!({
                "id":a.id,"name":a.name,"durationMs":a.duration_ms,
                "missing":false
            })).collect::<Vec<_>>(),
            "clips":p.clips.iter().scan(0u64,|offset,c|{
                let start=*offset;*offset+=c.duration_ms();
                Some(serde_json::json!({"id":c.id,"assetId":c.asset_id,
                    "inMs":c.in_ms,"outMs":c.out_ms,"muted":c.muted,"speed":c.speed,
                    "timelineStartMs":start,"timelineEndMs":*offset}))
            }).collect::<Vec<_>>()
        }))
        .map_err(|e| e.to_string())
    }

    pub fn preview(&self, p: &Project, b: &Batch) -> Preview {
        let mut candidate = p.clone();
        let mut changed = Vec::new();
        let mut errors = Vec::new();
        if b.api_version != 1 {
            errors.push("Unsupported command API version.".into());
        }
        if b.project_id != p.project_id {
            errors.push("Project ID changed.".into());
        }
        if b.base_revision != p.revision {
            errors.push("Project revision changed. Inspect again.".into());
        }
        if b.request_id.is_empty() || b.request_id.len() > 128 {
            errors.push("Invalid request ID.".into());
        }
        if b.commands.is_empty() || b.commands.len() > 100 {
            errors.push("Batch must contain 1 to 100 commands.".into());
        }
        for (i, cmd) in b.commands.iter().enumerate() {
            match apply_command(&mut candidate, cmd) {
                Ok(id) => changed.extend(id),
                Err(e) => errors.push(format!("Command {}: {}", i + 1, e)),
            }
        }
        if errors.is_empty() {
            candidate.revision = p.revision + 1;
            if let Err(e) = candidate.validate() {
                errors.push(e);
            }
        }
        changed.sort();
        changed.dedup();
        Preview {
            request_id: b.request_id.clone(),
            project_id: p.project_id.clone(),
            base_revision: p.revision,
            command_count: b.commands.len(),
            changed_clip_ids: changed,
            duration_ms: candidate.duration_ms(),
            errors,
        }
    }

    pub fn apply(&mut self, p: &mut Project, b: &Batch) -> Result<Preview, String> {
        let fingerprint = serde_json::to_string(b).map_err(|e| e.to_string())?;
        if let Some((prior, result)) = self.requests.get(&b.request_id) {
            return if prior == &fingerprint {
                Ok(result.clone())
            } else {
                Err("Request ID was already used with different commands.".into())
            };
        }
        let result = self.preview(p, b);
        if !result.errors.is_empty() {
            return Err(result.errors.join(" "));
        }
        let mut candidate = p.clone();
        for cmd in &b.commands {
            apply_command(&mut candidate, cmd)?;
        }
        self.past.push(p.clone());
        candidate.revision = p.revision + 1;
        *p = candidate;
        self.requests
            .insert(b.request_id.clone(), (fingerprint, result.clone()));
        Ok(result)
    }

    pub fn undo(&mut self, p: &mut Project) -> bool {
        if let Some(mut prev) = self.past.pop() {
            prev.revision = p.revision + 1;
            *p = prev;
            true
        } else {
            false
        }
    }
}

fn apply_command(p: &mut Project, cmd: &Command) -> Result<Vec<String>, String> {
    let i = p
        .clips
        .iter()
        .position(|c| {
            c.id.as_str()
                == match cmd {
                    Command::Trim { clip_id, .. }
                    | Command::Split { clip_id, .. }
                    | Command::Duplicate { clip_id, .. }
                    | Command::SetMute { clip_id, .. }
                    | Command::Move { clip_id, .. }
                    | Command::Remove { clip_id } => clip_id.as_str(),
                }
        })
        .ok_or("Clip ID not found.")?;
    let mut changed = vec![p.clips[i].id.clone()];
    match cmd {
        Command::Trim { in_ms, out_ms, .. } => {
            let length = p
                .asset(&p.clips[i].asset_id)
                .ok_or("Source asset missing.")?
                .duration_ms;
            if out_ms.saturating_sub(*in_ms) < 100 || *out_ms > length {
                return Err("Trim range is outside the source or shorter than 100 ms.".into());
            }
            p.clips[i].in_ms = *in_ms;
            p.clips[i].out_ms = *out_ms;
        }
        Command::Split {
            offset_ms,
            right_clip_id,
            ..
        } => {
            let c = p.clips[i].clone();
            // Offsets are timeline time; the cut is in source time.
            let cut = crate::warp::along(&c.look, c.speed, c.in_ms, *offset_ms as f64, c.in_ms, c.out_ms);
            if !(0. ..=9e15).contains(&cut) {
                return Err("Cut position overflow.".into());
            }
            let cut = cut.round() as u64;
            if cut.saturating_sub(c.in_ms) < 100 || c.out_ms.saturating_sub(cut) < 100 {
                return Err("Split needs at least 100 ms on both sides.".into());
            }
            if right_clip_id.is_empty() || p.clips.iter().any(|c| c.id == *right_clip_id) {
                return Err("New clip ID must be unique.".into());
            }
            p.clips[i].out_ms = cut;
            p.clips.insert(
                i + 1,
                Clip {
                    id: right_clip_id.clone(),
                    in_ms: cut,
                    ..c
                },
            );
            changed.push(right_clip_id.clone());
        }
        Command::Duplicate { new_clip_id, .. } => {
            if new_clip_id.is_empty() || p.clips.iter().any(|c| c.id == *new_clip_id) {
                return Err("New clip ID must be unique.".into());
            }
            let mut c = p.clips[i].clone();
            c.id = new_clip_id.clone();
            p.clips.insert(i + 1, c);
            changed.push(new_clip_id.clone());
        }
        Command::SetMute { muted, .. } => p.clips[i].muted = *muted,
        Command::Move { index, .. } => {
            if *index >= p.clips.len() {
                return Err("Move index is out of range.".into());
            }
            let clip = p.clips.remove(i);
            p.clips.insert(*index, clip);
        }
        Command::Remove { .. } => {
            p.clips.remove(i);
        }
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{Asset, Project};
    fn demo() -> Project {
        let mut p = Project::new("Agent demo");
        p.assets.push(Asset {
            id: "asset".into(),
            name: "one.mp4".into(),
            kind: "video".into(),
            path: "media/a.mp4".into(),
            size: 4,
            sha256: "a".repeat(64),
            duration_ms: 5000,
        });
        p.clips.push(Clip {
            id: "clip-1".into(),
            asset_id: "asset".into(),
            in_ms: 0,
            out_ms: 4000,
            muted: false,
            speed: 1.,
            look: serde_json::Value::Null,
        });
        p
    }
    fn batch(p: &Project, commands: Vec<Command>, id: &str) -> Batch {
        Batch {
            api_version: 1,
            project_id: p.project_id.clone(),
            base_revision: p.revision,
            request_id: id.into(),
            commands,
        }
    }
    #[test]
    fn preview_is_read_only_and_apply_is_one_undo() {
        let mut p = demo();
        let mut host = AgentControl::default();
        let b = batch(
            &p,
            vec![
                Command::Split {
                    clip_id: "clip-1".into(),
                    offset_ms: 2000,
                    right_clip_id: "clip-2".into(),
                },
                Command::SetMute {
                    clip_id: "clip-2".into(),
                    muted: true,
                },
            ],
            "batch-1",
        );
        let preview = host.preview(&p, &b);
        assert!(preview.errors.is_empty());
        assert_eq!(p.clips.len(), 1);
        host.apply(&mut p, &b).unwrap();
        assert_eq!(p.clips.len(), 2);
        assert!(p.clips[1].muted);
        assert!(host.undo(&mut p));
        assert_eq!(p.clips.len(), 1);
        assert_eq!(p.revision, 2);
    }
    #[test]
    fn stale_or_partly_invalid_batches_do_not_apply() {
        let mut p = demo();
        let mut host = AgentControl::default();
        let mut b = batch(
            &p,
            vec![
                Command::SetMute {
                    clip_id: "clip-1".into(),
                    muted: true,
                },
                Command::Remove {
                    clip_id: "missing".into(),
                },
            ],
            "bad",
        );
        assert!(!host.preview(&p, &b).errors.is_empty());
        assert!(host.apply(&mut p, &b).is_err());
        assert!(!p.clips[0].muted);
        b.base_revision = 3;
        assert!(host.apply(&mut p, &b).is_err());
    }
    #[test]
    fn retries_are_idempotent() {
        let mut p = demo();
        let mut host = AgentControl::default();
        let b = batch(
            &p,
            vec![Command::SetMute {
                clip_id: "clip-1".into(),
                muted: true,
            }],
            "once",
        );
        let a = host.apply(&mut p, &b).unwrap();
        let z = host.apply(&mut p, &b).unwrap();
        assert_eq!(a.changed_clip_ids, z.changed_clip_ids);
        assert_eq!(p.revision, 1);
        let mut changed = b.clone();
        changed.commands.clear();
        assert!(host.apply(&mut p, &changed).is_err());
    }
    #[test]
    fn inspect_has_no_media_bytes() {
        let p = demo();
        let json = AgentControl::default().inspect(&p).unwrap();
        assert!(json.contains("timelineStartMs"));
        assert!(!json.contains("base64"));
    }
}
