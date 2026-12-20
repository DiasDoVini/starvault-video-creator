// The channel brand of this browser. Small enough for localStorage. The logo itself is ordinary imported media.
import { create } from 'zustand'
import { brandParams, readBrand, type Brand } from '../model/brand'
import { applyBrand } from '../model/rebrand'
import type { Project } from '../model/types'
import { getAsset, useLibrary } from './library'

const KEY = 'starvault-brand'
const load = () => { try { return readBrand(JSON.parse(localStorage.getItem(KEY) ?? 'null')) } catch { return readBrand(null) } }
export const useBrand = create<Brand>(load)
export function saveBrand(b: Brand) { const next = readBrand(b); localStorage.setItem(KEY, JSON.stringify(next)); useBrand.setState(next) }
// another tab may have changed it
addEventListener('storage', e => { if (e.key === KEY) useBrand.setState(load()) })

/** The brand with a logo that is really here. The picture could have been erased with the browser data. */
const usable = (b: Brand) => { const a = getAsset(b.logo || undefined); return { brand: { ...b, logo: a ? b.logo : '' }, ratio: a?.w && a.h ? a.w / a.h : 1 } }
/** The brand to draw with now, for scenes people made. */
export const brandNow = () => usable(useBrand.getState())
/** What the brand adds to the params of a new scene. Needs the library loaded. */
export const sceneBrand = (scene: string, b: Brand = useBrand.getState()) => { const x = usable(b); return brandParams(x.brand, scene, x.ratio) }
/** Gives the brand to the scenes already in a project. Returns their groups. */
export const brandProject = (p: Project) => { const { kit, heroes } = useLibrary.getState(), x = usable(useBrand.getState()); return applyBrand(p, { assets: kit, heroes }, x.brand, x.ratio) }
/** Whether this media is the logo, which must outlive the projects that use it. */
export const isLogo = (id: string) => useBrand.getState().logo === `user:${id}`
