// What kind of screen this is. The sizes match the media queries at the end of styles.css.
import { useEffect, useState, useSyncExternalStore } from 'react'

const phone = matchMedia('(max-width: 820px), (max-height: 520px)'), finger = matchMedia('(pointer: coarse)')
const watch = (q: MediaQueryList) => (fn: () => void) => { q.addEventListener('change', fn); return () => q.removeEventListener('change', fn) }
const onPhone = watch(phone), onFinger = watch(finger)
export const isPhone = () => phone.matches
export const usePhone = () => useSyncExternalStore(onPhone, isPhone)
export const isTouch = () => finger.matches
export const useTouch = () => useSyncExternalStore(onFinger, isTouch)

/** The space the on-screen keyboard leaves, or null while it is closed. */
export function useKeyboard() {
  const [box, setBox] = useState<{ top: number; height: number } | null>(null)
  useEffect(() => {
    const v = visualViewport
    if (!v) return
    const look = () => {
      const open = v.scale < 1.05 && innerHeight - v.height > 120
      setBox(b => (!open ? null : b?.top === v.offsetTop && b.height === v.height ? b : { top: v.offsetTop, height: v.height }))
    }
    v.addEventListener('resize', look); v.addEventListener('scroll', look); look()
    return () => { v.removeEventListener('resize', look); v.removeEventListener('scroll', look) }
  }, [])
  const open = !!box
  useEffect(() => { if (open) document.activeElement?.scrollIntoView({ block: 'center' }) }, [open])
  return box
}
