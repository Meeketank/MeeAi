import type { Bridge, Control, ScreenInfo } from './types'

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
  async screen(): Promise<ScreenInfo> { return { windowTitle: this.title, process: 'notepad', controls: this.controls } }
  ocrLines: Control[] = []
  async ocr() { return this.ocrLines }
  async openApp(a: string) { this.calls.push(`open:${a}`) }
  async click(x: number, y: number, b: string, d: boolean) { this.calls.push(`click:${x},${y},${b},${d}`) }
  async typeText(t: string) { this.calls.push(`type:${t}`) }
  async press(c: string) { this.calls.push(`key:${c}`) }
  async scroll(dy: number) { this.calls.push(`scroll:${dy}`) }
  async userTookOver() { const t = this.takeOver; this.takeOver = false; return t }
  async markOwnInput() {}
  async annotate(x: number, y: number, l: string) { this.calls.push(`note:${x},${y},${l}`) }
  async clearAnnotations() { this.calls.push('clear') }
}
