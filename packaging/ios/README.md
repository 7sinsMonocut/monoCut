# iPhone and iPad offline build

This package is an Xcode project for local device installation. It includes the compiled Rust editor. No Node or Rust installation is needed on the Mac. This target requires Apple signing and has not been compiled or device-tested in the Linux build environment.

1. Extract the complete ZIP on a Mac and open `monoCut.xcodeproj` in Xcode.
2. In the monoCut target, choose **Signing & Capabilities**, select your signing team and choose a unique bundle identifier for your account if required.
3. Select your connected iPhone or iPad and choose **Product → Run**.
4. Test **Try sample**, an import from Files, a split and an MP4 export. **Download video** opens the system share sheet. Use a recent OS with WebCodecs support.

When starting from a source checkout, run `npm run build` followed by `packaging/ios/build.sh` and extract `dist/monoCut-iOS-Xcode.zip` first. The script includes the local index.html in the project directory.
