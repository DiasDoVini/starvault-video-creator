import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { HIT_RATE, LISTEN_VERSION, WAVE_RATE } from '../src/engine/beats'

it('has the waveform and beat of every kit sound ready, so nobody downloads a whole video for them', () => {
  for (const a of JSON.parse(readFileSync('public/kit/manifest.json', 'utf8')).assets.filter((a: { audio?: boolean }) => a.audio)) {
    const file = `public/kit/heard/${a.id}.json`
    expect(existsSync(file), `run scripts/hear-kit.mjs: ${file}`).toBe(true)
    const h = JSON.parse(readFileSync(file, 'utf8')), long = (s: string) => Buffer.from(s, 'base64').length
    expect(h.v, a.id).toBe(LISTEN_VERSION); expect(Math.abs(h.duration - a.duration), a.id).toBeLessThan(0.5)
    expect(Math.abs(long(h.wave) / WAVE_RATE - h.duration), a.id).toBeLessThan(0.1); expect(long(h.hits)).toBe(long(h.low)); expect(Math.abs(long(h.hits) / HIT_RATE - h.duration), a.id).toBeLessThan(0.1)
  }
})
