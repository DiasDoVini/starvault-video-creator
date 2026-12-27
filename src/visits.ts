// Counts visits with GoatCounter (goatcounter.com), which sets no cookies and keeps nothing that points to a person.
// No outside script runs: the count is one small request made here. Only the published site counts, only the kind of
// screen is sent (never a project, scene or file name), and a browser that asks not to be tracked is not counted.

export const COUNTER = 'https://starvault-video-creator.goatcounter.com/count'
export const SITE = 'diasdovini.github.io'
const SCREENS = new Set(['edit', 'agents', 'gallery', 'calculator', 'scene'])

/** The kind of screen a hash opens, such as /edit, without what comes after it. */
export function screenOf(hash: string): string {
  const first = hash.replace(/^#\/?/, '').split(/[/?]/)[0]
  return SCREENS.has(first) ? `/${first}` : '/'
}

/** Where the person came from, as a site name only, and nothing when it is this site or unknown. */
export function cameFrom(referrer: string, here: string): string {
  try { const host = new URL(referrer).hostname; return host && host !== here ? host : '' } catch { return '' }
}

export function countUrl(screen: string, from: string, width: number, height: number): string {
  const q = new URLSearchParams({ p: screen, t: screen === '/' ? 'Home' : screen.slice(1), s: `${Math.round(width)},${Math.round(height)}`, rnd: Math.random().toString(36).slice(2, 8) })
  if (from) q.set('r', from)
  return `${COUNTER}?${q}`
}

type Nav = { doNotTrack?: string | null; globalPrivacyControl?: boolean; webdriver?: boolean }

export function shouldCount(host: string, nav: Nav): boolean {
  return host === SITE && nav.doNotTrack !== '1' && nav.globalPrivacyControl !== true && !nav.webdriver
}

/** Counts the first screen and each new kind of screen after it, once per page load. */
export function startVisits(): void {
  if (!shouldCount(location.hostname, navigator as Nav)) return
  const seen = new Set<string>()
  const count = () => {
    const screen = screenOf(location.hash)
    if (seen.has(screen)) return
    seen.add(screen)
    const url = countUrl(screen, seen.size === 1 ? cameFrom(document.referrer, location.hostname) : '', innerWidth, innerHeight)
    try { if (!navigator.sendBeacon?.(url)) void fetch(url, { method: 'POST', mode: 'no-cors', keepalive: true }).catch(() => {}) } catch { /* a counter never gets in the way */ }
  }
  count()
  addEventListener('hashchange', count)
}
