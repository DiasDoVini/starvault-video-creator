import { describe, expect, it, vi } from 'vitest'

describe('crash report', () => {
  it('says where and what broke, and nothing from the projects', async () => {
    vi.stubGlobal('location', { hash: '#/edit/p123abc?x=1' })
    vi.stubGlobal('navigator', { userAgent: 'TestBrowser/1' })
    const { crashReport } = await import('../src/ui/Crash')
    const e = new Error('boom'); e.stack = 'Error: boom\n    at draw (https://diasdovini.github.io/starvault-video-creator/assets/index-ABC.js:1:2)\n    at x (y.js:3:4)'
    const r = crashReport(e)
    expect(r).toContain('Error: boom')
    expect(r).toContain('at draw (index-ABC.js:1:2)')
    expect(r).toContain('Screen: #/edit')
    expect(r).not.toContain('p123abc')
    expect(r).toContain('Browser: TestBrowser/1')
    vi.unstubAllGlobals()
  })
})
