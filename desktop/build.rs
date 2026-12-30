fn main() {
    println!("cargo:rerun-if-changed=../dist/monoCut.html");
    #[cfg(windows)]
    {
        let mut about = winresource::WindowsResource::new();
        about.set_icon("../dist/icon.ico").set("ProductName", "monoCut").set("FileDescription", "monoCut Video Editor").set("LegalCopyright", "Copyright (c) 7sinsMonocut");
        about.compile().expect("the icon and version of the program");
    }
}
