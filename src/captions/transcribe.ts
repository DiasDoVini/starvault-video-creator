// From the clips of a project to words with their place on the timeline. Interface and agents both come through here.
import { tr } from '../i18n'
import { makeTape, toTimeline } from '../model/captions'
import type { Project, Word } from '../model/types'
import { getAsset } from '../store/library'
import { CACHE, MODELS, device, download, filesOf, hungry, missing, running, tooWeak, useProcessor, type ModelId } from './models'
import { TapePlayer } from './sound'
import type { Job, Told } from './work'

export interface Ask { clips: string[]; model: ModelId; /** Nothing finds it out. */ lang?: string; /** Names that may come up, in one line. */ names?: string; /** The person agreed to the download. */ download: boolean; signal: AbortSignal; tell: (step: 'download' | 'load' | 'listen', p: number, note?: string) => void; onWords?: (w: Word[]) => void }
export interface Heard { words: Word[]; /** Stretches of the timeline where the times of the words are a guess. */ rough: [number, number][]; lang: string; seconds: number }
/** The model is not here yet, so somebody has to agree first. */
export class NeedsDownload extends Error { constructor(public bytes: number) { super('The speech model is not in this browser yet') } }

const isMemory = (m: string) => /memory|alloc|bad_alloc|RangeError|out of bounds|Aborted|buffer size|exceeds/i.test(m)
export async function transcribe(p: Project, q: Ask): Promise<Heard> {
  const tape = makeTape(p, q.clips, ref => getAsset(ref)?.duration)
  if (tape.length < 0.3) throw new Error(tr('There is no sound to listen to there', 'Não há som para ouvir aí'))
  if (tooWeak(q.model)) throw new Error(hungry())
  const on = await device(), { left } = await missing(q.model, on)
  if (left) { if (!q.download) throw new NeedsDownload(left); await download(q.model, on, q.signal, (n, all) => q.tell('download', n / all)) }
  q.signal.throwIfAborted(); q.tell('load', 0)
  const files = filesOf(q.model, on), w = new Worker(files.code.url, { type: 'module' })
  const player = new TapePlayer(tape), words: Word[] = [], rough: [number, number][] = []; let lang = q.lang ?? '', quit = () => {}
  running(q.model)
  try {
    await new Promise<void>((ok, fail) => {
      const broke = (why: string, loading: boolean) => {
        console.warn('Speech', on, why)
        if (on === 'gpu') { useProcessor(); fail(new Error(tr('The graphics card of this device could not run the speech model. Try again and the processor will do it, slower. It needs other files, so there is one more download', 'A placa de vídeo deste aparelho não conseguiu rodar o modelo de fala. Tente de novo e o processador fará isso, mais devagar. Ele usa outros arquivos, então haverá mais um download'))) }
        else fail(new Error(isMemory(why) ? hungry() : loading ? tr('The speech model could not start in this browser. Update the browser and try again', 'O modelo de fala não conseguiu iniciar neste navegador. Atualize o navegador e tente de novo') : `${tr('Listening stopped', 'A escuta parou')}: ${why}`))
      }
      quit = () => fail(q.signal.reason); q.signal.addEventListener('abort', quit); if (q.signal.aborted) quit()
      let ready = false
      w.onerror = e => { e.preventDefault(); broke(e.message || 'the worker stopped', !ready) }
      w.onmessage = (e: MessageEvent<Told>) => {
        const m = e.data
        if ('need' in m) player.piece(...m.need).then(pcm => w.postMessage({ pcm }, [pcm.buffer]), fail)
        else if ('loaded' in m) { ready = m.loaded === 1; q.tell('load', m.loaded) }
        else if ('at' in m) q.tell('listen', Math.min(1, m.at / tape.length))
        else if ('lang' in m) { lang = m.lang; q.tell('listen', 0, lang) }
        else if ('piece' in m) {
          const got = toTimeline(tape, m.piece.words)
          if (!got.length) return
          words.push(...got); if (m.piece.rough) rough.push([got[0].t, got.at(-1)!.t + got.at(-1)!.d]); q.onWords?.(got)
        }
        else if ('done' in m) { lang = m.done || lang; ok() }
        else broke(m.error, m.loading)
      }
      const { shape } = MODELS[q.model], job: Job = { cache: CACHE, files, shape, length: tape.length, lang: q.lang, names: q.names }
      w.postMessage({ job })
    })
  } finally { q.signal.removeEventListener('abort', quit); w.terminate(); running(null); void player.close() }
  if (!words.length && player.mute.size) throw new Error(tr('This browser cannot read the sound of that file', 'Este navegador não consegue ler o som desse arquivo'))
  return { words: words.sort((a, b) => a.t - b.t), rough, lang, seconds: tape.length }
}
