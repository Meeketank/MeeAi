import { invoke } from '@tauri-apps/api/core'
import { emit, listen, type UnlistenFn } from '@tauri-apps/api/event'
import type { Bridge, Button, Control, Mark, ScreenInfo, WindowInfo } from './core/types'
import { MockBridge } from './core/mock'

export const inTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/** A native call that never answers would leave a task on "Working" forever; this turns it into an error that names the call. */
function call<T>(name: string, args?: Record<string, unknown>, ms = 15000): Promise<T> {
  return Promise.race([
    invoke<T>(name, args),
    new Promise<T>((_, no) => setTimeout(() => no(new Error(`Windows did not answer "${name}" within ${ms / 1000} seconds.`)), ms)),
  ])
}

class TauriBridge implements Bridge {
  /** An app that does not answer Windows' control reading (WhatsApp while loading) falls back to the screen's text, never ends the task. */
  screen() { return call<ScreenInfo>('screen_info', undefined, 6000).catch(async () => ({ windowTitle: '', process: '', controls: await this.ocr().catch(() => []) })) }
  ocr() { return call<Control[]>('ocr_screen') }
  capture() { return call<{ data: string; width: number; height: number }>('capture_screen') }
  background(on: boolean) { return call<void>('set_background', { on }) }
  openApp(app: string) { return call<void>('open_app', { app }) }
  openIn(browser: string, url: string) { return call<void>('open_in', { browser, url }) }
  apps(refresh = false) { return call<{ name: string; target: string; from: string }[]>('list_apps', { refresh }, 45000) }
  launch(target: string) { return call<void>('launch_app', { target }) }
  quietMs() { return call<number | null>('ui_quiet_ms') }
  click(x: number, y: number, button: Button, double: boolean) { return call<void>('click', { x, y, button, double }) }
  drag(x1: number, y1: number, x2: number, y2: number) { return call<void>('drag', { x1, y1, x2, y2 }) }
  typeText(text: string) { return call<void>('type_text', { text }) }
  press(combo: string) { return call<void>('press', { combo }) }
  scroll(dy: number) { return call<void>('scroll', { dy }) }
  userTookOver() { return call<boolean>('user_took_over') }
  markOwnInput() { return call<void>('mark_own_input') }
  annotate(x: number, y: number, label: string) { return call<void>('annotate', { x, y, label }) }
  clearAnnotations() { return call<void>('clear_annotations') }
  marks(marks: Mark[]) { return call<void>('annotate_marks', { marks }) }
  windows() { return call<WindowInfo[]>('list_windows') }
  focus(query: string) { return call<string>('focus_window', { query }) }
}

/** In a normal browser (design preview) there is no PC to control, so a pretend one is used. */
export const bridge: Bridge = inTauri() ? new TauriBridge() : new MockBridge()

export const cmd = {
  showBar: () => invoke<void>('show_bar'),
  hideBar: () => invoke<void>('hide_bar'),
  showMain: () => invoke<void>('show_main'),
  stopAll: () => invoke<void>('stop_all'),
  engineStart: (name: string, exe: string, args: string[], port: number) => invoke<void>('engine_start', { name, exe, args, port }),
  engineStop: (name: string) => invoke<void>('engine_stop', { name }),
  engineStatus: () => invoke<{ name: string; running: boolean }[]>('engine_status'),
  dataDir: () => invoke<string>('data_dir'),
  writeText: (name: string, text: string) => invoke<string>('write_text', { name, text }),
}

export const bus = {
  emit: (name: string, payload?: unknown) => (inTauri() ? emit(name, payload) : Promise.resolve()),
  on: <T>(name: string, fn: (p: T) => void): Promise<UnlistenFn> => (inTauri() ? listen<T>(name, (e) => fn(e.payload)) : Promise.resolve(() => {})),
}
