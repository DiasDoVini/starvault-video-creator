import { expect, it } from 'vitest'
import { projectBeats } from '../src/model/beats'
import { insertClip, newClip, newProject, patchClip } from '../src/model/ops'
import { voiceSpans } from '../src/model/voice'

// a frozen picture is silent: the beat finder and the narration must not hear it
it('has no beat and no voice in a frozen frame', () => {
  const p = newProject(), a = insertClip(p, newClip('video', p, { asset: 'user:a', start: 0, duration: 4 })), sound = () => ({ grid: { times: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], bar: 0, bpm: 120 } as never, duration: 4 })
  expect(projectBeats(p, sound).length).toBeGreaterThan(4)
  patchClip(p, a.id, { freeze: true, voice: true }); expect(a.freeze).toBe(true); expect(projectBeats(p, sound)).toEqual([]); expect(voiceSpans(p, () => ({ peaks: [1, 1, 1, 1], duration: 4 }) as never)).toEqual([])
})
