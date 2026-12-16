export type Button = 'left' | 'right'

export interface Target {
  /** Visible name of the control, matched loosely. */
  name?: string
  role?: string
  x?: number
  y?: number
  /** A number shown by "show numbers". */
  mark?: number
}

export type Action =
  /** in: a browser to open the link with ("chrome"), instead of the default one. */
  | { kind: 'open'; app: string; in?: string }
  | { kind: 'click'; target: Target; button?: Button; double?: boolean }
  | { kind: 'type'; text: string }
  | { kind: 'key'; combo: string; times?: number }
  | { kind: 'scroll'; dy: number }
  | { kind: 'wait'; ms: number }
  | { kind: 'annotate'; target: Target; label: string; seek?: boolean }
  /** Reads the text of the front window aloud and into the log. */
  | { kind: 'read' }
  | { kind: 'say'; text: string }
  | { kind: 'switch'; app: string }
  | { kind: 'marks'; show: boolean }
  | { kind: 'drag'; from: Target; to: Target }
  /** The built-in AI writes the text (a letter, a paragraph), then it is typed where the cursor is. */
  | { kind: 'write'; prompt: string }

export interface Control {
  name: string
  role: string
  x: number
  y: number
  w: number
  h: number
  password: boolean
  /** Stable automation id, when the app gives one. */
  id?: string
  enabled?: boolean
  focused?: boolean
  /** Text inside an editable field, when readable. Never set for password fields. */
  value?: string | null
}

export interface WindowInfo { title: string; process: string; minimized: boolean }
export interface Mark { x: number; y: number; label: string }

export interface ScreenInfo {
  windowTitle: string
  process: string
  controls: Control[]
}

export type Risk = 'safe' | 'confirm' | 'blocked'

export interface Verdict {
  risk: Risk
  reason: string
}

export type SessionState = 'idle' | 'running' | 'waiting' | 'paused' | 'done' | 'stopped' | 'failed'

export interface LogEntry {
  at: number
  /** verified: checked on screen. unverified: done, but the screen gave no proof either way. */
  level: 'info' | 'action' | 'warn' | 'confirm' | 'blocked' | 'verified' | 'unverified'
  text: string
}

/** Everything the agent can do to the machine. Implemented natively on Windows, mocked in tests. */
export interface Bridge {
  screen(): Promise<ScreenInfo>
  /** Reads text from pixels when an app exposes no controls. */
  ocr(): Promise<Control[]>
  /** Picture of the primary screen (base64 BMP) for the vision model. width/height are screen pixels. */
  capture?(): Promise<{ data: string; width: number; height: number }>
  /** Work inside the window behind MeeAi without the pointer or keyboard. */
  background?(on: boolean): Promise<void>
  openApp(app: string): Promise<void>
  /** Opens a web link in a named browser. Optional: without it the default browser is used. */
  openIn?(browser: string, url: string): Promise<void>
  /** Every app in the Start menu or on the desktop. Optional: without it apps open by name only. */
  apps?(refresh?: boolean): Promise<{ name: string; target: string; from: string }[]>
  /** Starts an app from apps() by its target. */
  launch?(target: string): Promise<void>
  /** Ms since the front app last changed, from UI events. Null or missing: fall back to re-reading the screen. */
  quietMs?(): Promise<number | null>
  click(x: number, y: number, button: Button, double: boolean): Promise<void>
  drag(x1: number, y1: number, x2: number, y2: number): Promise<void>
  typeText(text: string): Promise<void>
  press(combo: string): Promise<void>
  scroll(dy: number): Promise<void>
  /** True when the person touched mouse or keyboard since the agent's last action. */
  userTookOver(): Promise<boolean>
  /** Marks the current input state as "ours" so the next check only sees real user input. */
  markOwnInput(): Promise<void>
  annotate(x: number, y: number, label: string): Promise<void>
  marks(marks: Mark[]): Promise<void>
  windows(): Promise<WindowInfo[]>
  /** Brings a window to the front by program or title. Resolves with its title. */
  focus(query: string): Promise<string>
  clearAnnotations(): Promise<void>
}
