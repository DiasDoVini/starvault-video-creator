import { create } from 'zustand'
import { ITEM_KINDS, type Asset } from './model/types'

export type Lang = 'en' | 'pt'
const first = (): Lang => { try { const s = localStorage.getItem('starvault-lang'); if (s === 'en' || s === 'pt') return s } catch { /* private mode */ } return 'en' }
export const useLang = create<{ lang: Lang }>(() => ({ lang: first() }))
export function setLang(lang: Lang) { try { localStorage.setItem('starvault-lang', lang) } catch { /* private mode */ } document.documentElement.lang = lang === 'pt' ? 'pt-BR' : 'en'; useLang.setState({ lang }) }
/** Both languages sit next to each other where the text is used. App re-renders everything when the language changes. */
export const tr = (en: string, pt: string) => (useLang.getState().lang === 'pt' ? pt : en)
export const nameOf = (o: { name: string; namePt?: string }) => tr(o.name, o.namePt || o.name)
/** Type, price and limit of an upgrade, in one line. */
export function itemFacts(i: NonNullable<Asset['item']>, pt = useLang.getState().lang === 'pt') {
  const kind = pt ? ITEM_KINDS.find(k => k[0] === i.kind)?.[1] ?? i.kind : i.kind
  return [kind, i.price ? `${pt ? 'Preço' : 'Price'} ${i.price.toLocaleString(pt ? 'pt-BR' : 'en-US')}` : '', i.stack > 1 ? `${pt ? 'Até' : 'Up to'} ${i.stack}×` : ''].filter(Boolean).join(' · ')
}
