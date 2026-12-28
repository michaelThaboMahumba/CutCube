# Changelog

All notable changes to CutCube will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/2.0.0.html).

## [0.3.2] - 2026-12-28

### Added
- Anonymous sign-in on launch: new users start the app silently without a popup; profile icon opens email/password modal to upgrade in place, preserving existing projects and credits
- Email and password sign-in/sign-up modal: AuthDialog offers Log in and Sign up tabs with free-editing note and legal copy; opens on launch when signed out; profile menu links to it
- Continue anonymously option: new users can start the app without immediately providing an email
- Pricing cards for unauthenticated users: billing section renders Go/Pro/Zen pricing cards when no session is active, allowing plan browsing before signing in

### Changed
- Profile menu updated with continue-anonymously flow
- Auth flow improved: existing users can upgrade from anonymous to email/password in place, preserving all data

---

## [0.3.1] - 2026-12-25

### Added
- Dodo Payments SDK integration: billing API with Go/Pro/Zen plans, checkout sessions, webhook verification, and idempotency key handling
- Supabase backend: versioned RLS migrations, Dodo webhook verification/idempotency, server-side entitlements, usage and rate-limit edge functions
- Eight official Dodo Billing SDK components adapted to CutCube tokens: pricing-table-one, subscription-management, usage-meter-circle, billing-screen, payment-method-selector, invoice-history, and dialogs
- TanStack Query usage cache for billing data with hosted-checkout handoff

### Changed
- Settings window redesigned: Zed-style layout with sidebar search and sections, immediate save, reset to default, keyboard navigation
- AI system design documented: SDK evaluation for script generation, transcription/TTS, domain model covering capability registry, discriminated request/response and voiceover state, route resolver, and job state machine

---

## [0.3.0] - 2026-12-22

### Added
- Full workflow: launch → open movie → loading → real scene detection → scenes/trim/script/voiceover/mix/format → export → done
- Design tokens and shared shell: title bar, toolbar, resizable panels, timeline area, status bar
- Videos screen and Scenes screen: four-across grid, keyboard selection, length filter, real FFmpeg thumbnails
- Trim screen with nudge fields and draggable timeline handles
- Narration storyboard, Mix and Format screens
- App menu with About and bug-report dialogs, icon tooltips, wifi signal bars
- Voiceover record/upload saved through Rust with FFprobe duration
- Rust `scan_videos` folder scan with a unit test

### Changed
- Migrated from legacy issues to structured AGENTS.md
- Updated to Node 20 for Vite 8 compatibility
- FFmpeg/FFprobe at `~/.cache/cutcube/tools` with `CUTCUBE_TOOLS_DIR` override

---

## [0.2.0] - 2026-12-15

### Added
- Initial CutCube redesign: Phosphor icons (Regular weight), improved UI polish
- Settings window: Zed-style layout with sidebar, dark mode surfaces
- About page: bug reporting, version info, legal copy
- Native menu: macOS-only, frontend menu for Linux and Windows

---

## [0.1.0] - 2026-12-10

### Added
- CutCube desktop application scaffold
- Tauri 2 setup with React + TypeScript + Vite
- Core plugin configuration
- Basic UI framework with dark surfaces and muted text
