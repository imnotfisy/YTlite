# YTlite

A private, ad-free YouTube desktop client for Windows, written in Rust (wry + WebView2) with a fully custom interface. Not affiliated with YouTube or Google.

## Features
- Ad-free playback via yt-dlp, optional Google sign-in
- Unlimited offline downloads (as much as your disk allows), download queue
- Playlists, Watch later, picture-in-picture, watch stats
- Chapters, transcripts, comments, channel pages
- Accent colours, compact mode, automatic yt-dlp updates
- Audio-only mode, sleep timer, A-B loop, 4K, queue, search filters
- Follow channels without an account, backup and Takeout import
- System tray, notifications, start with Windows, portable mode, 5 languages
- Animated installer and in-app updates

## Install
Download **YTlite.Setup.x.y.z.exe** from the [latest release](https://github.com/imnotfisy/YTlite/releases/latest) and run it. The first launch downloads yt-dlp and ffmpeg for you.

## Updates
YTlite reads [ersion.json](version.json) from this repository on start-up. When a newer version is listed it shows the release notes and, on request, downloads and runs the new installer.
To publish an update: bump the version in Cargo.toml and installer/Cargo.toml, build, upload the setup as a release asset, then edit ersion.json.

## Build
`
cargo build --release
cd installer
set YTLITE_PAYLOAD=..\target\release\ytlite.exe
cargo build --release
`
Requires Rust and the MSVC build tools. The setup in installer/target/release embeds the app.

## License
MIT

## Android

`android/` holds a native Android app (Kotlin, Jetpack Compose, Media3) with its own mobile UI in the same style as the desktop app.

- Home, search with suggestions, 144p–4K playback, background audio, picture-in-picture, sleep timer, SponsorBlock
- Queue, downloads (limited only by free space), local Following feed
- Google sign-in: personalised Home, subscriptions, history, Watch later, Liked videos, playlists; Follow/Like/Watch later sync to your account
- Install the APK from the latest `android-v*` release. It is signed with a debug key, so Android may ask you to allow installs from unknown sources.

Build: `cd android && ./gradlew assembleRelease` (JDK 17 and the Android SDK; set `sdk.dir` in `android/local.properties`).
