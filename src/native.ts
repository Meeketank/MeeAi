import { invoke } from '@tauri-apps/api/core'
import { emit, listen, type UnlistenFn } from '@tauri-apps/api/event'
import type { Bridge, Button, Control, Mark, ScreenInfo, WindowInfo } from './core/types'
import { MockBridge } from './core/mock'

export const inTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

class TauriBridge implements Bridge {
  screen() { return invoke<ScreenInfo>('screen_info') }
  ocr() { return invoke<Control[]>('ocr_screen') }
  openApp(app: string) { return invoke<void>('open_app', { app }) }
  apps(refresh = false) { return invoke<{ name: string; target: string; from: string }[]>('list_apps', { refresh }) }
  launch(target: string) { return invoke<void>('launch_app', { target }) }
  quietMs() { return invoke<number | null>('ui_quiet_ms') }
  click(x: number, y: number, button: Button, double: boolean) { return invoke<void>('click', { x, y, button, double }) }
  drag(x1: number, y1: number, x2: number, y2: number) { return invoke<void>('drag', { x1, y1, x2, y2 }) }
  typeText(text: string) { return invoke<void>('type_text', { text }) }
  press(combo: string) { return invoke<void>('press', { combo }) }
  scroll(dy: number) { return invoke<void>('scroll', { dy }) }
  userTookOver() { return invoke<boolean>('user_took_over') }
  markOwnInput() { return invoke<void>('mark_own_input') }
  annotate(x: number, y: number, label: string) { return invoke<void>('annotate', { x, y, label }) }
  clearAnnotations() { return invoke<void>('clear_annotations') }
  marks(marks: Mark[]) { return invoke<void>('annotate_marks', { marks }) }
  windows() { return invoke<WindowInfo[]>('list_windows') }
  focus(query: string) { return invoke<string>('focus_window', { query }) }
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
