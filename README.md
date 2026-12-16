# MeeAi

<p align="center"><img src="docs/banner.svg" alt="MeeAi: say it, your Windows PC does it" width="100%"></p>

<p align="center">
  <a href="https://github.com/Meeketank/MeeAi/actions/workflows/meeai.yml"><img src="https://github.com/Meeketank/MeeAi/actions/workflows/meeai.yml/badge.svg" alt="Build"></a>
  <a href="https://github.com/Meeketank/MeeAi/releases/latest"><img src="https://img.shields.io/github/v/release/Meeketank/MeeAi?label=release" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4" alt="Windows 10 and 11">
</p>

<p align="center"><b><a href="https://github.com/Meeketank/MeeAi/releases/latest/download/MeeAi-Setup.exe">Download</a> · <a href="https://meeai.meeket.in">Website</a> · <a href="CONTRIBUTING.md">Contribute</a> · <a href="docs/status.md">Feature status</a></b></p>

MeeAi is a voice assistant that controls your Windows PC while you watch. By default its AI runs on your machine, with no account and no API key.

## Features

- **Voice or typing** in English, Hindi and Hinglish.
- **Sees the screen** through Windows UI Automation, OCR and a local vision model.
- **Companion** that flies to what it is about to use.
- **Background mode** works in the window behind without your mouse.
- **Safety first:** asks before delete, send and pay; never types passwords; Esc twice stops everything.
- **Optional cloud models** (OpenAI, Claude, Gemini, OpenRouter) with your own key.
- **MCP server** so Claude Code, Codex or Cursor can ask it to act.

## How it works

```mermaid
flowchart LR
  A[You speak or type] --> B[Rules, then local or cloud model]
  B --> C{Safety gate}
  C -->|risky| D[Asks you]
  C -->|safe| E[Acts on Windows]
  D --> E
  E --> F[Checks the screen]
```

## Privacy

Cloud models are off until you turn them on; when on, requests, control names and sometimes a screen picture go to your provider. Windows speech sends audio to Microsoft; choose MeeAi private voice to keep it on your PC. MeeAi asks GitHub whether a newer build exists.

Double-Esc stop and background mode follow ideas from [Freefall](https://github.com/walidboulanouar/freefall) (MIT).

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
