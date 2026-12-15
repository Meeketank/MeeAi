import type { Bridge, Control, Mark, ScreenInfo, WindowInfo } from './types'

/** In-memory bridge for tests and for running the interface in a normal browser. */
export class MockBridge implements Bridge {
  calls: string[] = []
  title = 'Untitled - Notepad'
  controls: Control[] = [
    { name: 'Save', role: 'button', x: 100, y: 100, w: 60, h: 24, password: false },
    { name: 'Delete', role: 'button', x: 200, y: 100, w: 60, h: 24, password: false },
    { name: 'Send', role: 'button', x: 300, y: 100, w: 60, h: 24, password: false },
  ]
  takeOver = false
  process = 'notepad'
  /** What a click on a named control does to the pretend screen, to test verification. */
  effects: Record<string, (m: MockBridge) => void> = {}
  /** Mirrors typing into the focused field, like a real edit box. */
  echoTyping = true
  openWindows: WindowInfo[] = [{ title: 'Budget.xlsx - Excel', process: 'excel', minimized: false }]
  async screen(): Promise<ScreenInfo> { return { windowTitle: this.title, process: this.process, controls: this.controls.map((c) => ({ ...c })) } }
  ocrLines: Control[] = []
  async ocr() { return this.ocrLines }
  installed = [
    { name: 'Spotify', target: 'shell:AppsFolder\\Spotify!App', from: 'start' },
    { name: 'Word', target: 'shell:AppsFolder\\Microsoft.Office.WINWORD.EXE.15', from: 'start' },
    { name: 'WordPad', target: 'shell:AppsFolder\\WordPad', from: 'start' },
    { name: 'Tally Prime', target: 'C:\\Users\\Public\\Desktop\\Tally Prime.lnk', from: 'desktop' },
  ]
  quietMs?: () => Promise<number | null>
  async apps() { return this.installed }
  async launch(t: string) { this.calls.push(`launch:${t}`); const a = this.installed.find((x) => x.target === t)!; this.process = a.name.toLowerCase(); this.title = a.name }
  async openApp(a: string) { this.calls.push(`open:${a}`); this.process = a; this.title = `Untitled - ${a}` }
  async click(x: number, y: number, b: string, d: boolean) {
    this.calls.push(`click:${x},${y},${b},${d}`)
    const hit = this.controls.find((c) => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h)
    if (hit) this.effects[hit.name]?.(this)
  }
  async drag(a: number, b: number, c: number, d: number) { this.calls.push(`drag:${a},${b}>${c},${d}`) }
  async typeText(t: string) {
    this.calls.push(`type:${t}`)
    const f = this.controls.find((c) => c.focused && c.value !== undefined)
    if (f && this.echoTyping) f.value = (f.value ?? '') + t
  }
  async press(c: string) { this.calls.push(`key:${c}`) }
  async scroll(dy: number) { this.calls.push(`scroll:${dy}`) }
  async userTookOver() { const t = this.takeOver; this.takeOver = false; return t }
  async markOwnInput() {}
  async annotate(x: number, y: number, l: string) { this.calls.push(`note:${x},${y},${l}`) }
  async clearAnnotations() { this.calls.push('clear') }
  async marks(m: Mark[]) { this.calls.push(`marks:${m.length}`) }
  async windows() { return [{ title: this.title, process: this.process, minimized: false }, ...this.openWindows.filter((w) => w.title !== this.title)] }
  async focus(q: string) {
    const w = this.openWindows.find((x) => x.process === q.toLowerCase() || x.title.toLowerCase().includes(q.toLowerCase()))
    if (!w) throw new Error(`No open window matches "${q}".`)
    this.calls.push(`focus:${w.process}`); this.title = w.title; this.process = w.process
    return w.title
  }
}
