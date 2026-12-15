# Ten improvements over conventional computer-use agents

A conventional computer-use agent runs one loop: take a screenshot, send it to a large model, get one click back, repeat. Every step pays for a full image upload and a full model call, the agent cannot tell "still loading" from "nothing happened", and it guesses when two buttons look alike.

The ten ideas below attack those weaknesses with things a Windows PC can already do locally. Each one names its architecture, what it needs, what it costs to run, where it falls short, and how to measure whether it helps. "Cost" here means CPU, memory and time on your PC. Nothing below needs a paid service.

The five marked **Built** are implemented in this repository and covered by tests in `src/core/improvements.test.ts`. The others are designed and ranked for the next round.

| # | Improvement | Status |
| --- | --- | --- |
| 1 | Verified execution: settle, diff, check | **Built** |
| 2 | Confident locator that asks instead of guessing | **Built** |
| 3 | Operational memory of what worked | **Built** |
| 4 | Acting while you are still speaking | **Built** |
| 5 | Numbered marks for pointing by voice | **Built** |
| 6 | Event-driven perception (no polling) | Designed, next |
| 7 | Learning by demonstration | Designed |
| 8 | Local model cascade with grammar-constrained output | Partly built |
| 9 | Cross-application working set | Partly built |
| 10 | Speculative pre-resolution of the next step | Designed |

---

## 1. Verified execution: settle, diff, check (Built)

**Problem it solves.** Agents either sleep a fixed time after each action (slow, and still wrong on a slow app) or claim success without looking.

**Architecture.** `src/core/perception.ts` and `Session.step` in `src/core/session.ts`.
1. Before acting, read the window's control tree (UI Automation).
2. Act.
3. *Settle*: poll the tree every 70 ms and fingerprint it. The screen is settled when the fingerprint has not changed for 200 ms and nothing on screen looks busy (a progress bar, or a label such as "Loading", "Please wait", "Saving", or "Not responding" in the title). Timeout 5 s, 10 s for app launches.
4. *Diff* before and after by stable identity (automation id when the app gives one, otherwise role and name), so a button that moved is not reported as "removed and added".
5. *Check* the step's own postcondition: an app launch must bring a matching window to the front; typed text must appear in the focused field's value; a click must change something visible; a window switch must change the foreground.
6. Report one of three outcomes, never more confident than the evidence: **checked on screen**, **done but not confirmed**, or **failed**. A failure stops the plan rather than pressing on.
7. If a message that reads like trouble ("error", "denied", "cannot", "not responding") appears after a step, the session pauses and shows it, instead of clicking past it.

It never retries a non-idempotent action on its own. Clicking "Toggle" twice because the first click "seemed" to do nothing would undo the work.

**Requirements.** UI Automation (built into Windows). Rust reads `AutomationId`, `IsEnabled`, `HasKeyboardFocus` and the `ValuePattern` text of edit fields (never for password fields).

**Cost.** One tree read is typically tens of milliseconds for an ordinary window. Settling adds the 200 ms quiet window plus however long the app is really busy. The Activity page shows the real median and 95th percentile for each phase measured on your PC.

**Limits.** Apps that expose nothing to UI Automation (some games, remote desktops, canvas apps) give no structural evidence, so their steps land as "not confirmed". A click that changes only pixels (a colour swatch) is also "not confirmed". Fingerprints cap at 600 controls per window.

**Measured benefit.** Share of steps verified, share unverified, share failed, and settle time, all shown on the Activity page from real runs. The target to beat is the fixed 1 to 2 s sleep many agents use: settle finishes as soon as the app is quiet.

## 2. Confident locator that asks instead of guessing (Built)

**Problem.** "Click Save" on a screen with a Save button, a Save label and a disabled Save menu item. Most agents take the first match.

**Architecture.** `src/core/locate.ts`. Every candidate is scored on several signals:
- name match: exact, prefix, all words present, typo-tolerant edit distance (swapped letters count once, which is how people and speech recognisers err), substring;
- role fit for the verb: buttons, links and menu items for "click", edit fields for "type";
- disabled controls and password fields are pushed down;
- a learned bonus from improvement 3.

The result carries a confidence. If two different controls of the same kind, in different places, score within 0.08 of each other, MeeAi draws numbers on both and asks which one you meant. Low confidence is said out loud in the log. Not found triggers a bounded recovery: wait for the screen to settle, look again, scroll once, then Windows OCR, then hand back to you.

**Requirements.** None beyond item 1.

**Cost.** Linear in the number of controls; well under a millisecond for hundreds.

**Limits.** It matches visible names. A control with no name (an icon-only button without an accessible label) can only be reached through OCR, numbered marks or a position.

**Measured benefit.** Wrong-target clicks become questions. Test: `asks when two look-alike controls tie`.

## 3. Operational memory of what worked (Built)

**Problem.** Agents re-solve the same screen every time and re-ask the same question.

**Architecture.** `src/core/memory.ts`. Keyed by program and request ("excel" and "export"), it stores the chosen control's name, role, automation id and rough position, with success and failure counts. A Bayesian-style trust score `(ok + 1) / (ok + bad + 2)` turns into a locator bonus that grows with success and turns into a penalty after repeated failure. Your answer to an ambiguity question is stored, so the same question is not asked twice.

**Requirements.** Local storage only. Viewable and deletable per program in Rules and trust.

**Cost.** A few hundred bytes per learned control.

**Limits.** Learns only from tasks you run through MeeAi. A large app redesign makes old entries useless until they decay through failures (or you forget that program).

**Measured benefit.** Fewer ambiguity questions per task and higher locator confidence on repeat tasks. Test: `raises trust with success and lowers it with failure`.

## 4. Acting while you are still speaking (Built)

**Problem.** Voice agents wait for the end of the sentence. A long instruction wastes seconds.

**Architecture.** `src/core/stream.ts` plus `src/core/voice.ts`. The microphone runs through an energy-based speech detector in 20 ms frames. While you speak, a rolling snapshot is transcribed by local whisper.cpp about once a second. A clause commits only when (a) a later clause has started after it ("open Excel, then ..."), (b) it read exactly the same in two snapshots in a row, and (c) the offline reader understands it fully. So recogniser revisions of your last words never trigger an action. The final transcript commits whatever is left. Corrections such as "wait, only Steel instead" are recognised as corrections, not as stop, and replace the rest of the plan.

**Requirements.** whisper.cpp server (optional engine). Microphone permission from Windows.

**Cost.** Repeated partial transcription: roughly one small-model inference per second of speech. On a modern 4-core CPU the `small.en` model keeps up with speech; slower PCs should use `base.en`.

**Limits.** Stability needs two agreeing snapshots, so the first action starts about 1 to 2 s after the clause is spoken, not instantly. Utterances longer than 12 s use only their last 12 s for partials (the final transcript is complete).

**Measured benefit.** Time from end of speech to first action, which drops from "transcribe the whole sentence, then plan" to near zero for multi-clause requests. Tests: `commits finished clauses only once they are stable`, `does not act when the recogniser revises earlier words`.

## 5. Numbered marks for pointing by voice (Built)

**Problem.** Some things have no usable name ("the third icon"), and hands-free users cannot point.

**Architecture.** "Show numbers" draws a numbered badge on every enabled, actionable control (deduplicated so overlapping elements get one number) in a click-through overlay window. "Click 7", "double click 12" or just "7" acts on that control. The same overlay shows the choices when the locator asks a question. The safety check judges the real control behind the number, so "click 2" on a Delete button still asks first (test: `judges the real control behind a number`).

**Requirements.** The overlay window (transparent, always on top, ignores the mouse).

**Cost.** One tree read and one draw.

**Limits.** At most 99 numbers. Dense toolbars can produce small, crowded badges.

**Measured benefit.** Any visible actionable control is reachable by voice in one command.

## 6. Event-driven perception (Designed, next)

**Idea.** Replace polling with Windows' own change notifications: `SetWinEventHook` for foreground, show, hide, name and value changes, plus UI Automation `StructureChanged` and `FocusChanged` handlers. Keep a live in-memory tree that is patched by events, so "what changed" is known the moment it happens.

**Requirements.** A dedicated COM thread with a message loop in Rust; events forwarded to the interface through Tauri events.

**Cost.** Near zero when idle. Busy apps (a browser with animations) can flood events, so a coalescing window of about 30 ms is needed.

**Limits.** Some apps raise few or wrong events; polling stays as a fallback.

**Benefit to measure.** Settle latency and CPU use during long tasks, compared with item 1's polling.

## 7. Learning by demonstration (Designed)

**Idea.** "Watch me." While you work, low-level mouse and keyboard hooks record your clicks; for each click, `ElementFromPoint` resolves the control you hit, so the recording becomes "click Export in Excel", not "click at 812, 304". The result is offered as a playbook with blanks where you typed values.

**Requirements.** `WH_MOUSE_LL` and `WH_KEYBOARD_LL` hooks on a message-loop thread, only while recording is visibly on.

**Cost.** Microseconds per input event.

**Limits.** Privacy: it must never run silently, and typed text inside password fields must never be recorded. Drag gestures and canvas work do not translate into named steps.

**Benefit to measure.** Time to create a reusable automation, versus writing it.

## 8. Local model cascade with grammar-constrained output (Partly built)

**Built.** The local planner sends a JSON schema in `response_format`, which llama.cpp compiles into a grammar, so a small model cannot return broken or chatty output. Every returned step is re-validated into the fixed step shapes. Screen context is a short text picture of the window (names of controls, not pixels) with card numbers, keys and codes removed first (`src/core/redact.ts`).

**Designed.** A cascade: the offline reader (zero cost) handles most commands; a 1 to 3 billion parameter model handles the rest; a larger local model is called only when the small one's plan fails validation or names controls that are not on screen. Plans are scored against the live control list before running.

**Cost.** Each tier only runs when the tier below gives up.

**Limits.** Small local models plan short tasks well and long, vague tasks poorly. This does not make them equal to large cloud models.

## 9. Cross-application working set (Partly built)

**Built.** MeeAi lists real top-level windows and can bring one to the front by program or title ("go back to the spreadsheet", "switch to Word"), with the result verified.

**Designed.** A small graph of what the current task has touched: windows, the files in their titles, values that were copied, the last control used in each app. It resolves references such as "that file", "the report" and "paste it into the email", and restores focus automatically if another window steals it mid-task.

**Limits.** Session-only by design. It must not become a log of everything you do.

## 10. Speculative pre-resolution of the next step (Designed)

**Idea.** While step N is settling, look up step N+1's target in the latest tree. If it is already there, the click is ready the moment settling ends; if not, the agent knows early that a recovery is coming.

**Cost.** One extra locate per step, which is cheap.

**Limits.** A wrong prediction costs nothing because the target is always re-checked right before acting.

**Benefit to measure.** The "find the control" phase on the Activity page.

---

## What this deliberately does not claim

- It does not understand pictures, charts or diagrams. That needs a vision model; a small local one (a quantised vision-language model through llama.cpp) can be added behind the same perception interface, but will be slow on a CPU and is not built here.
- It does not do speaker identification, emotion detection or sound classification.
- Graphical automation is slower and less certain than an API. For high-volume or money-critical work, use scripts with validation.
