let impl: (id: string) => void = () => {}
export const setNav = (f: (id: string) => void) => { impl = f }
export const go = (id: 'home' | 'live' | 'playbooks' | 'skills' | 'safety' | 'engines' | 'activity' | 'settings') => impl(id)
