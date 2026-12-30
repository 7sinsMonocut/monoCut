use std::{env, fmt::Write, fs, path::Path};

fn main() {
    println!("cargo:rerun-if-changed=../dist/monoCut.html");
    tools();
    #[cfg(windows)]
    {
        let mut about = winresource::WindowsResource::new();
        about.set_icon("../dist/icon.ico").set("ProductName", "monoCut").set("FileDescription", "monoCut Video Editor").set("LegalCopyright", "Copyright (c) 7sinsMonocut");
        about.compile().expect("the icon and version of the program");
    }
}
/// The scripts of Local Tools travel inside the program.
fn tools() {
    let root = Path::new(&env::var("CARGO_MANIFEST_DIR").unwrap()).join("../companion");
    let mut list = String::from("pub const FILES: &[(&str, &[u8])] = &[\n");
    for folder in ["", "extensions/"] {
        println!("cargo:rerun-if-changed=../companion/{folder}");
        let mut names: Vec<String> = fs::read_dir(root.join(folder)).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).filter(|n| n.ends_with(".py") || n.ends_with(".json")).collect();
        names.sort();
        for name in names {
            let path = root.join(folder).join(&name);
            println!("cargo:rerun-if-changed={}", path.display());
            writeln!(list, "    ({:?}, include_bytes!({:?})),", format!("{folder}{name}"), path.to_str().unwrap()).unwrap();
        }
    }
    fs::write(Path::new(&env::var("OUT_DIR").unwrap()).join("tools.rs"), list + "];\n").unwrap();
}
