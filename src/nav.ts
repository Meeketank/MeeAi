let impl: (id: string) => void = () => {}
export const setNav = (f: (id: string) => void) => { impl = f }
export type Page = 'home' | 'live' | 'playbooks' | 'safety' | 'engines' | 'activity' | 'settings'
export const go = (id: Page) => impl(id)
