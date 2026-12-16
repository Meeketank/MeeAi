# Feature status

Honest status of every capability, as of version 0.1.0.

- **Built**: implemented and covered by automated tests on the logic. The Windows parts compile for Windows but have **not yet been run on a real Windows PC** from this repository; the first installer build is the first real run.
- **Partial**: some of it is built; the note says what is missing.
- **Needs engine**: works once you add the free local engine (llama.cpp or whisper.cpp).
- **Planned**: designed, not built.
- **Not supported**: out of scope for a local app, said plainly.

## Perception

| Capability | Status | Notes |
| --- | --- | --- |
| Read controls of the front window (name, role, position, enabled, focus, automation id) | Built | Windows UI Automation, up to 600 controls |
| Read text in edit fields | Built | ValuePattern; never for password fields |
| OCR of the whole screen | Built | Windows.Media.Ocr, primary monitor, needs an OCR language installed in Windows |
| Window list and active app | Built | |
| Visual change detection | Built | Structural diff of the control tree, not pixels |
| Loading and busy detection | Built | Progress bars, busy labels, "Not responding" |
| Error dialog detection after a step | Built | Pauses and shows the message |
| Multi-monitor | Partial | Overlay and marks span every monitor; OCR reads the primary one |
| Event-driven updates instead of polling | Built | WinEvent hooks on the front app; the screen is read once when it goes quiet |
| Fast screen read | Built | One cached UI Automation call per read instead of one call per property |
| Read the screen aloud ("read this") | Built | UI text in reading order, OCR when the app exposes none |
| Scroll until something appears | Built | Stops at the end of the page |
| Icons and pictures without names | Partial | Built-in Qwen3.5 vision, primary monitor, always asks before clicking. Not on 32 GB+ PCs (text-only brain). Not yet tried on a real PC |

## Voice

| Capability | Status | Notes |
| --- | --- | --- |
| Continuous listening with speech detection | Needs engine | whisper.cpp |
| Partial transcripts and stop within about a second | Needs engine | |
| Acting on finished clauses while still speaking | Needs engine | Improvement 4, logic built and tested |
| Corrections ("wait, only Steel instead") | Built | |
| Hold to talk (hold Ctrl+Alt+Space) with a glass edge glow and live captions | Built | |
| Hindi, Hinglish and English (UI and commands) | Built | Offline word and verb rules; Hindi speech needs a multilingual whisper model |
| Dictation mode ("start dictation") | Needs engine | Types everything you say until "stop dictation" |
| Spoken replies | Built | Only installed Windows voices, so nothing leaves the PC |
| Speaker identification, emotion, sound events | Not supported | |

## Planning and control

| Capability | Status | Notes |
| --- | --- | --- |
| Offline sentence reader (open, click, double/right click, type, press, scroll, wait, search, switch to, show numbers, click by number) | Built | |
| Free-form requests | Needs engine | llama.cpp with a JSON schema grammar |
| Mouse: glide, click, double, right, scroll | Built | SendInput |
| Keyboard: text (Unicode), shortcuts, F-keys, arrows | Built | |
| Drag and drop | Built | `drag "A" to "B"` |
| Open any installed app by name (Start menu, Store apps, desktop shortcuts), with typo tolerance and a question when two fit | Built | Get-StartApps plus a desktop scan; only listed apps can be launched |
| Window switching | Built | |
| Cloud models (OpenAI, Claude, Gemini, OpenRouter) | Partial | Your own key, stored in Windows Credential Manager. Not tried against a live provider |
| MCP server for coding agents | Partial | 127.0.0.1 with a token, asks before each task. Not tried with a live client |
| Esc twice stops everything, on-screen companion | Partial | Not tried on a real PC |
| Background mode (no pointer or keyboard) | Partial | Press buttons, tick boxes and fill text boxes through UI Automation. No shortcuts, scroll or drag. Not yet tried on a real PC |
| Verified steps (checked, not confirmed, failed) | Built | Improvement 1 |
| Recovery: wait, look again, scroll, OCR, then ask | Built | Bounded: 6 retries per task |
| Ask when two controls look alike | Built | Improvement 2 |
| Learned controls per program | Built | Improvement 3 |
| Numbered marks | Built | Improvement 5 |
| Preview (ghost run) and Teach me | Built | |
| Playbooks (Routines) with blanks | Built | |
| Everyday PC: volume, media keys, lock, screenshot, emoji, clipboard history, 40 Settings pages, file search, sums, time and date | Built | |
| Mail drafts in the default mail app, Gmail or Outlook web | Built | Opened filled in, never sent; you press Send |
| Office know-how: Excel cells, formulas, tables, chart, sort, filter, freeze; Word headings, replace, formatting; PowerPoint slides, titles, points, slideshow | Built | Keyboard and ribbon keytips; English Office UI assumed for placeholders |
| Browser: find a tab, search inside the page, search Google, YouTube and other sites, open a website | Built | Edge and Chrome shortcuts |
| Skills page with every command, run or preview | Built | Each example is tested |
| Suggest saving a task done 3 times as a playbook | Built | |
| Pause when you touch mouse or keyboard | Built | Compares Windows' last-input time with MeeAi's own |
| Browser DOM automation | Not supported yet | Browsers are driven through their accessibility tree like any app |
| Coding, Excel formulas, Word documents | Partial | Through the interface like a person would; no direct file or API access |

## Safety and privacy

| Capability | Status |
| --- | --- |
| Asks before delete, send, pay, order, irreversible keys | Built |
| Refuses password fields and login, banking, UPI, card and OTP screens | Built |
| Plain-English rules ("Ask before ...", "Never ...") | Built |
| Trust per program (normal, ask, hands-off) | Built |
| Real control behind "click 2" is the one checked | Built |
| Stop button, tray Stop, Ctrl+Alt+X | Built |
| Planner limited to 127.0.0.1, output re-validated | Built |
| Secrets removed before planning | Built |
| Receipts of every task | Built |
| No analytics, no account, no automatic downloads | Built |

## Background app

| Capability | Status |
| --- | --- |
| Tray icon and menu, close to tray | Built |
| Global hotkeys (Ctrl+Alt+Space, Ctrl+Alt+X) | Built |
| Quick bar | Built |
| Start with Windows (optional) | Built |
| Single instance | Built |
| NSIS installer | Built by the workflow in build/ |
| Code signing | Not done; Windows SmartScreen will warn on first run |
| Auto-update | Planned |

## Performance

The Activity page shows real timings measured on your PC per phase (read, find, act, settle) with median and 95th percentile, and the share of steps checked, not confirmed and failed. No numbers are published here until they are measured on real hardware.
