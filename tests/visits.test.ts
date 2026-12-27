import { describe, expect, it } from 'vitest'
import { cameFrom, countUrl, screenOf, shouldCount, SITE } from '../src/visits'

describe('visit counter', () => {
  it('sends the kind of screen and never what comes after it', () => {
    expect(screenOf('')).toBe('/')
    expect(screenOf('#/')).toBe('/')
    expect(screenOf('#/edit/9f2c-project-id')).toBe('/edit')
    expect(screenOf('#/scene/secret-scene-code')).toBe('/scene')
    expect(screenOf('#/calculator?kind=plan')).toBe('/calculator')
    expect(screenOf('#/gallery/some-scene')).toBe('/gallery')
    expect(screenOf('#/templates')).toBe('/')
    expect(screenOf('#/whatever/my-name')).toBe('/')
  })

  it('keeps only the name of the site the person came from', () => {
    expect(cameFrom('https://discord.com/channels/1/2?x=y', SITE)).toBe('discord.com')
    expect(cameFrom(`https://${SITE}/starvault-video-creator/#/edit/abc`, SITE)).toBe('')
    expect(cameFrom('', SITE)).toBe('')
    expect(cameFrom('not a url', SITE)).toBe('')
  })

  it('builds a GoatCounter count with no ids in it', () => {
    const url = new URL(countUrl('/edit', 'discord.com', 1280.4, 719.6))
    expect(url.origin).toBe('https://starvault-video-creator.goatcounter.com')
    expect(url.pathname).toBe('/count')
    expect(url.searchParams.get('p')).toBe('/edit')
    expect(url.searchParams.get('r')).toBe('discord.com')
    expect(url.searchParams.get('s')).toBe('1280,720')
    expect([...url.searchParams.keys()].sort()).toEqual(['p', 'r', 'rnd', 's', 't'])
    expect(new URL(countUrl('/', '', 400, 800)).searchParams.has('r')).toBe(false)
  })

  it('counts only the published site, and not browsers that ask not to be tracked', () => {
    expect(shouldCount(SITE, {})).toBe(true)
    expect(shouldCount('localhost', {})).toBe(false)
    expect(shouldCount(SITE, { doNotTrack: '1' })).toBe(false)
    expect(shouldCount(SITE, { globalPrivacyControl: true })).toBe(false)
    expect(shouldCount(SITE, { webdriver: true })).toBe(false)
  })
})
