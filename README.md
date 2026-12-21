# CutCube

Turn movies into narrated videos for TikTok, Reels and Shorts. Find scenes, trim clips, write scripts, generate voiceovers and mix audio in one desktop workflow. AI assists while you control every edit.

## Stack

- **Tauri 2** (Rust) desktop shell
- **React 19 + TypeScript + Vite**
- **Tailwind CSS 4** with shadcn-style UI components
- **Zustand** for app state and **TanStack Query** for async data
- **Dockview** available for dockable panels
- **FFmpeg / FFprobe** driven from Rust (`ffmpeg-sidecar`) for probing, scene detection and rendering
- **Supabase JS** for optional accounts and sync
- **Tear** property-based tests (Vitest for TypeScript, `tear-pbt` for Rust)
- Tauri plugins: dialog, fs, shell, opener, store, log, notification, updater, process, os, window-state, single-instance

## Prerequisites

- Rust (stable) and Node.js 20+
- pnpm 10+
- **FFmpeg and FFprobe** on `PATH`, or in `~/.cache/cutcube/tools`
  (override with `CUTCUBE_TOOLS_DIR`)
- **Linux** (Debian/Ubuntu):
  ```sh
  sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file \
    libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
  ```
- **macOS**: Xcode command line tools
- **Windows**: Microsoft C++ Build Tools and WebView2

## Develop

```sh
pnpm install
pnpm tauri dev
```

Frontend only (browser at http://localhost:1420):

```sh
pnpm dev
```

Type-check and build the frontend:

```sh
pnpm build
```

Rust checks:

```sh
cargo check --manifest-path src-tauri/Cargo.toml
```

Tests (Tear property tests included):

```sh
pnpm test        # TypeScript properties through Vitest
pnpm test:rust   # Rust unit, property and FFmpeg smoke tests
```

## Configuration

Copy `.env.example` to `.env` to connect Supabase (optional; the app works
locally without it):

```sh
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

## Release and auto-updates

Releases are published by `.github/workflows/release.yml` when a `v*` tag is
pushed (or manually from the Actions tab). The workflow builds Linux, Windows,
macOS (Apple Silicon and Intel) installers and uploads them as a draft GitHub
release with the updater manifest.

The updater public key lives in `src-tauri/tauri.conf.json`. The matching
private key must never be committed. Add it to the repository secrets:

- `TAURI_SIGNING_PRIVATE_KEY` - the private key contents (or a path on the runner)
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` - its password, if it has one

Also replace `OWNER/cutcube` in the updater endpoint with the real GitHub
repository. To generate a new keypair:

```sh
pnpm tauri signer generate -w ~/.tauri/cutcube.key
```

## Layout

```
src/                 React frontend
  commands/          Command definitions shared by menus, palette and shortcuts
  components/        Editor, layout and shadcn-style UI components
  hooks/             Hotkeys, menu events, theme, playback ticker
  lib/               Commands, formatting, logging, notifications, Supabase, updater
  screens/           Launch, editor and settings screens
  stores/            Zustand stores (project, playback, UI, preferences, auth)
src-tauri/
  src/
    commands.rs      Tauri commands: movie info, scene detection, export
    media.rs         FFmpeg/FFprobe: probing, scene cuts, reel rendering
    menu.rs          Native menu
    lib.rs           Plugin setup and menu wiring
worker/              Cloudflare Worker backend (planned)
_extracted/          Design reference mockups (not shipped)
```
