# Architecture

```
 voice (mic -> local whisper.cpp)     typed text / quick bar / playbooks
              \                           /
               v                         v
        parser (offline)  --unknown-->  local planner (llama.cpp on 127.0.0.1, optional)
               \                         /
                v                       v
                  Session  (queue, pause, stop, take-over detection)
                     |
                     v   every step
        safety guard rails -> your rules -> per-program trust
                     |   safe / ask you / refused
                     v
               Bridge (Tauri commands)
   UI Automation | OCR | SendInput | overlay | engines
```

## Why not stream video to a model

The cloud product streams video to a large multimodal model. That is not possible offline on a typical PC. MeeAi instead reads the structure of the screen (names, roles and positions of controls) from Windows UI Automation, which is faster than any vision model and exact. For apps that expose nothing, Windows OCR supplies text with positions. The result is a short text picture of the window that a small local model can plan against.

What this gives up: charts, pictures, icons without names, and unusual custom-drawn interfaces are not understood. A vision model could be added behind the same `Bridge.screen()` shape later.

## Speed

There is no screenshot, upload, think, download loop. A step is: read controls (tens of milliseconds), act, mark input as ours, repeat. The pause between steps is a setting. Local model planning only happens for sentences the offline reader cannot parse, and then once per request, not once per click.

## Real-time interruption

* `userTookOver()` compares Windows' last-input tick with the tick recorded after the agent's own last injected input. If they differ, a person touched something and the session pauses.
* Stop words ("stop", "wait", "cancel") during a run halt it. "Wait, don't include X" is treated as a correction, not a stop.
* Voice: the microphone is cut into 20 ms frames with a speech detector. While a sentence is still being spoken, a rolling snapshot is transcribed about every 1.1 s so "stop" is recognised before the sentence ends.
* `Ctrl+Alt+X`, the tray menu and the Stop button all call the same hard stop, which clears the queue, rejects open questions and removes annotations.

## Background

The window hides to the tray instead of closing, a single instance is enforced, and optional autostart launches with `--background` straight to the tray.
