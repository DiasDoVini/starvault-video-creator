import { create } from 'zustand'

export type Lang = 'en' | 'pt'
const first = (): Lang => { try { const s = localStorage.getItem('starvault-lang'); if (s === 'en' || s === 'pt') return s } catch { /* private mode */ } return 'en' }
export const useLang = create<{ lang: Lang }>(() => ({ lang: first() }))
export function setLang(lang: Lang) { try { localStorage.setItem('starvault-lang', lang) } catch { /* private mode */ } document.documentElement.lang = lang === 'pt' ? 'pt-BR' : 'en'; useLang.setState({ lang }) }
/** Both languages sit next to each other where the text is used. App re-renders everything when the language changes. */
export const tr = (en: string, pt: string) => (useLang.getState().lang === 'pt' ? pt : en)
export const nameOf = (o: { name: string; namePt?: string }) => tr(o.name, o.namePt || o.name)
