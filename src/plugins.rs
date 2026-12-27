//! Built-in plugin registry and host API compatibility checks.

pub const HOST_API_MAJOR: u32 = 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BuiltinPlugin {
    pub id: &'static str,
    pub name: &'static str,
    pub version: &'static str,
    pub host_api_major: u32,
    pub permission: &'static str,
}

impl BuiltinPlugin {
    pub const fn compatible(self) -> bool {
        self.host_api_major == HOST_API_MAJOR
    }
}

pub const BUILTINS: &[BuiltinPlugin] = &[
    BuiltinPlugin {
        id: "agent-control",
        name: "Agent Control",
        version: "0.2.0",
        host_api_major: 1,
        permission: "Read the edit context and apply reviewed timeline batches",
    },
    BuiltinPlugin {
        id: "manga-recap",
        name: "Manga Recap",
        version: "0.3.0",
        host_api_major: 1,
        permission: "Read imported page images and edit their local panel and narration data",
    },
];

pub fn find(id: &str) -> Option<&'static BuiltinPlugin> {
    BUILTINS.iter().find(|plugin| plugin.id == id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builtin_ids_are_unique_and_host_api_is_supported() {
        for (index, plugin) in BUILTINS.iter().enumerate() {
            assert!(plugin.compatible());
            assert!(!plugin.id.is_empty());
            assert!(!BUILTINS[index + 1..]
                .iter()
                .any(|other| other.id == plugin.id));
        }
    }

    #[test]
    fn lookup_is_namespaced_by_stable_id() {
        assert_eq!(find("agent-control").unwrap().name, "Agent Control");
        assert_eq!(find("manga-recap").unwrap().version, "0.3.0");
        assert!(find("unknown").is_none());
    }

    #[test]
    fn incompatible_host_major_is_disabled() {
        let plugin = BuiltinPlugin {
            host_api_major: HOST_API_MAJOR + 1,
            ..BUILTINS[0]
        };
        assert!(!plugin.compatible());
    }
}
