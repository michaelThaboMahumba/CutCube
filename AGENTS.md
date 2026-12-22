# AGENTS.md — CutCube

CutCube  turns a full movie into a
narrated vertical reel for TikTok, Reels and Shorts. The user finds scenes,
trims clips, writes a script, records or generates a voiceover, mixes audio and
exports in 9:16 or 16:9. AI assists, but the user keeps control of every edit.

 The app itself is a new desktop build, so treat the mockups as the source of truth for
look and flow, and write fresh production code.

## Design references

The two zips are extracted into `_extracted/`:

- `_extracted/screens/` — the desktop app flow, one `.dc.html` artboard per
  screen, plus `canvas.json` (artboard order, titles, sizes) and a README.
  - 01 launch, 02 empty, 03 loading, 04 analyzing, 05 scene selected,
    06 trim, 07 script, 08 export format, 09 export progress, 10 export done,
    11 error, 12 settings/billing, 13 landing, plus `Empty`, `Export`, `Scene`.
- `_extracted/landing/` — the marketing landing page artboard.

These are **reference mockups, not production code**. The markup is generated
Design Component HTML with inline styles and a React runtime. Read the exact
values (colors, spacing, radii, type sizes, layout) from the inline styles and
replicate them faithfully in our own components and styling system. Never ship
the mockup files or `_runtime/`/`vendor/` scripts.

To view a mockup, serve the folder over HTTP (for example
`python3 -I -m http.server` in `_extracted/screens`) and open the artboard.

### Design tokens observed in the mockups

- Surfaces: `#171917` (app), `#121412` (chrome/status bar), `#141714`,
  `#1a1d1a`, `#1d221d`, `#1e211e`, `#252925`
- Borders: `#2d332d`, `#3a423b`, `#4a544c`
- Text: `#f2f7f3` / `#e8efe9` (primary), `#aab3ac` (secondary),
  `#8c968e` (muted), `#4f5a51` (disabled)
- Accent: mint `#a8ecc4` on dark green `#0d2418`; tint `#a8ecc414`
- Font: Inter (UI), system-ui fallback; IBM Plex Mono on the landing page
- Pills for buttons, 8–12px radii on panels, 1280×800 desktop window

## Target stack

Native desktop shell:

- **Tauri 2** (Rust) as the desktop shell, with the official plugins below.
- Frontend: **React + TypeScript + Vite** (see the decision note at the end).
- Styling: plain CSS / CSS modules with the tokens above, or a small utility
  layer. Do not add a heavy component kit that fights the mockup.
- State: React state plus a small store (Zustand) if needed. Use TanStack Query
  only if server-ish async data appears. Keep high-frequency values (playhead,
  drag position) out of React state.

### Tauri plugins to start with

| Need | Plugin |
| --- | --- |
| Open/save movie and export files | `tauri-plugin-dialog` |
| Read/write project files, exports | `tauri-plugin-fs` |
| Run `ffmpeg`/`ffprobe` sidecars | `tauri-plugin-shell` |
| Open the export folder in the OS file manager | `tauri-plugin-opener` |
| Persist settings, recent projects | `tauri-plugin-store` |
| App logs | `tauri-plugin-log` |
| Export-done notifications | `tauri-plugin-notification` |
| Window state restore | `tauri-plugin-window-state` |
| Single window on double-open | `tauri-plugin-single-instance` |
| OS info / platform branches | `tauri-plugin-os` |
| App updates | `tauri-plugin-updater` + `tauri-plugin-process` |
| Project database (optional) | `tauri-plugin-sql` (SQLite) |

Add plugins deliberately, one at a time, with only the permissions the feature
needs. Tauri 2 permissions live in `src-tauri/capabilities/*.json`.

## Architecture rules

- Heavy media work (probe, decode, scene detection, transcode, mixdown) runs in
  **Rust** in the Tauri core process or a worker, never on the UI thread. Use
  long-running commands with progress events (`tauri::ipc::Channel` or events)
  so the UI can render progress like screen 09.
- Use `ffmpeg`/`ffprobe` via sidecar, with binaries bundled per platform. Check
  for them at startup and show screen 11-style errors when they are missing.
- Keep all filesystem access scoped: the user picks files/folders through the
  dialog, and we only touch paths we were granted. Never expose a generic
  `read any path` command to the frontend.
- Frontend commands are thin typed wrappers (`src/lib/ipc.ts`) around `invoke`.
  Types are shared with Rust via `specta`/`tauri-specta` or hand-written TS
  mirrors kept in one place.
- Long tasks must be cancellable (screen 09 has "Cancel export").
- Project state is a serializable document (scenes, trims, script, voiceover,
  mix, format). Autosave it and keep undo history in the backend.
- Preview plays generated H.264 **proxy** files from `renders/`, never the
  source movie: codec support differs across WebView2, WKWebView and WebKitGTK.
  Generate proxies with ffmpeg in Rust and expose them through a scoped path.
- High-frequency UI (playhead, trim handles, waveform) updates via refs,
  `requestAnimationFrame` or canvas, not React state. Timeline interactions are
  custom components built on pointer events.
- Billing/AI calls (scene finding, voiceover generation) go through a backend
  service module, never with API keys in the frontend bundle.
- Accessibility and keyboard shortcuts matter for an editor: menu bar, focus
  rings, space to play/pause, arrow keys to step frames.
- Keep previews in `renders/` and final deliverables in `exports/` in the user's
  project folder.

## Backend services (planned)

The cloud side is a hybrid:

- **Supabase** owns Postgres and Auth only: sign in/out, anonymous sign-in,
  row-level security. Do not put business logic in Supabase Edge Functions;
  it would tie the rules to Supabase's runtime.
- **Cloudflare Worker (Hono)** owns business logic: billing webhooks and
  entitlements, AI proxying (cloud models via OpenRouter), credit metering and
  the MCP server. It verifies the Supabase JWT on every request.
- Structure the Worker as Repository → Service → Controller → Routes.
- Local AI (whisper.cpp transcription, local scene-finding models) runs in the
  Rust side behind one provider interface per capability. Cloud AI goes through
  the Worker so keys stay server-side and every call is metered.
- Meter credits server-side from day one: AI and voiceover will dominate cost.
- Free-tier limits are planning estimates; re-check them at launch. Supabase
  free projects pause after a week of inactivity.

## Suggested layout

What exists today:

```
src/
  commands/          # command definitions used by menus, palette, shortcuts
  components/
    editor/          # preview, timeline, step layout, export dialog, states
      steps/         # scenes, trim, script, voiceover, mix, format
    layout/          # titlebar, workflow sidebar, status bar
    ui/              # shadcn-style primitives
  hooks/             # hotkeys, menu events, theme, playback ticker
  lib/               # commands, format, ipc helpers, logger, notifications, updater
  screens/           # launch, editor, settings
  stores/            # Zustand: project, playback, preferences, UI
  index.css          # Tailwind 4 + design tokens
src-tauri/
  src/
    commands.rs      # movie_info (incl. MP4 duration), export_project
    menu.rs          # native menu, ids shared with the frontend commands
    lib.rs           # plugin setup and menu wiring
  capabilities/      # Tauri 2 permission files
  icons/
worker/              # Cloudflare Worker "cutcube": landing page + platform downloads
public/
  logo-lab.html      # 6 live 3D logo concepts (three.js) — design scratch, not linked in the app
  logo/              # chosen mark: cutcube-mark.svg, -mono.svg, cutcube-icon.svg, icons/, preview.html
                     # plus the crafted hero asset: cutcube-hero-dark.svg, -light.svg, hero-preview.html
scripts/logo/
  gen-logo.mjs            # regenerates the flat vector mark + icon source (never hand-edit the SVGs)
  build-logo-asset.mjs    # regenerates the hero asset with the anatomy-asset skill kit
_extracted/          # design references only (not shipped)
```

Logo: "Voxel Cut" — an isometric cube whose front and side faces each carry the
same 5×5 block-built C, mint `#a8ecc4` blocks on a dark green shell.
- Flat mark (app icon, wordmark, favicon, small sizes): `node scripts/logo/gen-logo.mjs`;
  adopt the app icons with `pnpm exec tauri icon public/logo/cutcube-icon.svg`.
- Crafted hero (landing / splash, subtle CSS-only block motion): 
  `ANATOMY_KIT=<anatomy-asset>/kit node scripts/logo/build-logo-asset.mjs`
  (defaults to `~/.config/opencode/skills/nestlyhost_domains/anatomy-asset/kit`).

## Commands

Verified on this machine: Node v20.20.2 (via nvm), pnpm 10.34.9, Rust 1.100.0.
`ffmpeg` is **not** installed yet.

- Use Node 20.19+ or 22.12+ (`.nvmrc` pins 20); the default Node 18 is too old
  for Vite 8.
- Dev: `pnpm tauri dev`
- Build: `pnpm tauri build`
- Frontend only: `pnpm dev`, `pnpm build`
- Tests: `pnpm test` (Vitest + Tear property tests), `pnpm test:rust` (Rust
  unit, property and FFmpeg smoke tests)
- Rust: `cargo check` / `cargo test` inside `src-tauri/`
- Media tools: `ffmpeg` + `ffprobe` on `PATH`, or in
  `~/.cache/cutcube/tools` (override with `CUTCUBE_TOOLS_DIR`).

## Current implementation status

- The workflow runs end-to-end: launch → open movie → loading → real scene
  detection → scenes/trim/script/voiceover/mix/format → export → done.
- The start screen and title bar follow the Zed welcome layout: a single
  centred column, a hamburger menu instead of in-app text menus, and Phosphor
  icons (Regular). The native menu is macOS-only; the frontend menu covers
  Linux and Windows.
- One footer (`StatusBar`) is shared by the start and project screens:
  connection state, AI mode, save state, current job with cancel, update
  warnings, usage/plan/version, and an overflow menu on narrow windows.
- Settings opens in its own webview window (label `settings`) on Tauri, and
  in-app in the browser fallback. It follows the Zed settings layout and only
  lists settings that actually work.
- Projects autosave to the webview's local storage with a real save state
  (Saving / Saved / Save failed with Retry), and the last project can be
  restored on launch.
- `movie_info` probes with FFprobe and falls back to the MP4/MOV `mvhd` parser.
  `detect_scenes` runs FFmpeg's scene-score filter in Rust and streams
  `analysis-progress` events to the UI. Jobs can be cancelled cooperatively
  (`cancel_job` kills the FFmpeg process).
- `export_reel` writes `project.json` + `script.txt` and renders `reel.mp4`
  with FFmpeg: trim, concat, crop to 9:16/16:9, channel volumes and an optional
  voiceover track. `export_project` writes the bundle only.
- FFmpeg/FFprobe are resolved from `CUTCUBE_TOOLS_DIR`, then
  `~/.cache/cutcube/tools`, then `PATH`. This machine has static FFmpeg 7.0.2
  in the cache folder; there is no system-wide install.
- Preview is still a designed placeholder: play a generated H.264 proxy once
  proxies are produced.
- Voiceover recording uses `MediaRecorder` and saves absolute paths in the app
  data dir.
- Supabase JS is wired (`src/lib/supabase.ts`, `src/stores/auth.ts`) but stays
  inert until `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set.
- Property tests use **Tear**: `src/lib/format.test.ts` through Vitest, and
  `tear-pbt` properties in the Rust modules. Saved failures land in
  `.tear-failures/` (gitignored).
- Automatic update checks can be turned off in Settings → Updates; a manual
  check is always available. Updates are offered, never installed silently.
- The `cutcube` Worker serves the landing page and platform-aware downloads
  (`/download`). It is **not deployed**: the Cloudflare credentials available in
  the environment belong to the Motswana Intelligence account, while the
  user's account is `michalemahumba`. See `worker/README.md`.
- Dockview is installed for future dockable panels but the editor uses the
  fixed mockup layout.

## Conventions

- TypeScript strict, no `any` in shared types.
- Components are small and presentational; business logic lives in stores and
  the Rust backend.
- Every user-facing string is written like the mockups: short, plain, no jargon.
  Never surface stack names, API keys, env vars, FFmpeg or "backend" details in
  the UI.
- New redesigned surfaces use Phosphor icons (Regular weight); older editor
  surfaces still use Lucide until they are migrated.
- Match the mockup look pixel-faithfully before adding anything new.
- Commit style: imperative subject, e.g. `Add scene detection command`.

## Decision note: frontend framework

**React is the choice**, recorded after weighing SolidJS.

- SolidJS was a serious candidate: fine-grained reactivity without a virtual
  DOM suits an editor UI that updates constantly (playhead, timeline zoom,
  waveforms, progress), and its runtime is tiny. Its ecosystem, however, is much
  smaller, and the libraries we want (shadcn/ui, Phosphor, TanStack) are
  React-first. Ports exist but add friction.
- React's performance cost is manageable if high-frequency values stay out of
  React state (refs, `requestAnimationFrame`, canvas for the waveform).
- Framework-agnostic libraries we may use in either case: WaveSurfer.js (or a
  Rust-generated peaks file), Mediabunny for in-webview probing if ever needed.
- Rejected for the editing core: Remotion, Twick, react-video-editor and
  similar browser-rendering stacks. They duplicate the Rust/ffmpeg pipeline,
  and Remotion has licensing conditions.
- No editor SDK is needed for trim/export: those are ffmpeg calls from Rust.
  The webview only needs preview playback, a custom timeline and a waveform.
