# Safety model

Three layers run before every step, in this order. Any of them can refuse or ask; none can approve what an earlier layer refused.

1. **Built-in guard rails** (`src/core/safety.ts`). Not configurable.
   * Clicks on controls named like delete, remove, erase, uninstall, send, submit, post, pay, buy, order, transfer ask first.
   * Typing into a password field, and any action while the window title looks like a login, password, bank, UPI, card or OTP screen, is refused.
   * Shift+Delete, Alt+F4, Ctrl+Alt+Delete and text that looks like a destructive shell command ask first.
2. **Your rules** (`src/core/rules.ts`). Plain English lines. "Ask before ..." asks, "Never ..." refuses, "... without my approval" asks. Rules only make things stricter.
3. **Trust per program** (`src/core/trust.ts`). Hands-off refuses any action in that program. Ask makes every step confirm. Password managers, Windows security prompts and credential dialogs start hands-off.

Apps are launched by name only; names containing shell characters are refused in Rust before anything runs. The local planner may only talk to a loopback address, and everything it returns is re-validated into a fixed set of step shapes.

Limits to know about:

* Matching is by the visible name of a control. A button called "Go" that actually deletes will not be caught by name. Preview first for anything important.
* Windows blocks input into programs running as administrator unless MeeAi does too.
* This is graphical automation. For high-volume or money-critical work use scripts and APIs with validation.
