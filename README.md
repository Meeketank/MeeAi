# MeeAi

A private, supervised AI assistant that uses your Windows PC for you. It lives in the tray, listens, reads the screen, moves the pointer, types, and points things out while you watch. By default its AI runs on your machine with no API key. Cloud models (your own key) and an MCP server for coding agents are optional and off until you turn them on. Double-Esc stop and background mode follow ideas from [Freefall](https://github.com/walidboulanouar/freefall) (MIT).

Short alternative name: **Axon** (one constant in `src/core/brand.ts`).

## What is in here

| Folder | What |
| --- | --- |
| `src/core` | The agent: sentence reader, safety guard rails, plain-English rules, supervised session, playbooks, local planner, voice. Pure TypeScript, fully tested. |
| `src/ui`, `src/*.ts`, `*.html` | The interface: welcome tour, home, live view, playbooks, rules and trust, engines, activity, settings, quick bar, on-screen overlay. |
| `src-tauri` | The Windows shell (Rust, Tauri 2): tray, global hotkeys, UI Automation, Windows OCR, mouse and keyboard injection, overlay window, local engine launcher. |
| `site` | The download website. Static, Vercel ready. |
| `build` | The GitHub Actions workflow to copy into `.github/workflows` (sessions cannot add workflow files). |
| `docs` | Architecture, safety model, local engines. |

## Run it

```
npm ci
npm run dev          # the interface in a browser, with a pretend PC (no real control)
npm test             # 48 tests on the agent core
npx tauri dev        # the real app, on Windows
npx tauri build      # MeeAi-Setup.exe (NSIS) in src-tauri/target/release/bundle/nsis
```

Windows needs Rust 1.97.0 (pinned in `src-tauri/rust-toolchain.toml`) and the WebView2 runtime that ships with Windows 10 and 11.

## Website on Vercel

Import the repository in Vercel and deploy. `vercel.json` already points the output at `site/`, with no build step. The Download button links to the latest GitHub release asset `MeeAi-Setup.exe`. If the repository is private, set `RELEASES_REPO` in `site/config.js` to a public repository that holds the releases.

## Hotkeys

`Ctrl+Alt+Space` opens the quick bar anywhere. `Ctrl+Alt+X` stops everything.

## Docs

- `docs/improvements.md`: ten improvements over conventional computer-use agents, five of them built.
- `docs/status.md`: what is built, partial, needs a free local engine, planned, or not supported.
- `docs/architecture.md`, `docs/safety.md`, `docs/engines.md`.

## Release

`.github/workflows/meeai.yml` builds the installer on Windows for every push. Every merge to main publishes `MeeAi-Setup.exe` on the Releases page, which the website's Download button uses.
