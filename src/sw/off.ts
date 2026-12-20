// The way out: published instead of the worker when config.ts says so. It erases what the worker saved and removes it. Projects are not in the caches.
import { isOurs } from './rules'
const sw = self as unknown as { registration: { unregister(): Promise<boolean> }; skipWaiting(): Promise<void>; addEventListener(type: string, fn: (e: Event & { waitUntil(p: Promise<unknown>): void }) => void): void }
sw.addEventListener('install', e => e.waitUntil(sw.skipWaiting()))
sw.addEventListener('activate', e => e.waitUntil((async () => { for (const n of await caches.keys()) if (isOurs(n)) await caches.delete(n); await sw.registration.unregister() })()))
