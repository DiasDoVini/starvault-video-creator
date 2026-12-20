// Colour and blur for browsers whose canvas has no filter property, which today means every browser on an iPhone.
import type { Filters } from '../model/types'
import type { Frame } from './render'

export const hasCanvasFilter = () => typeof CanvasRenderingContext2D !== 'undefined' && 'filter' in CanvasRenderingContext2D.prototype

type M = number[] // 3 rows of r, g, b, offset
const mul = (a: M, b: M): M => [0, 1, 2].flatMap(r => [0, 1, 2, 3].map(c => a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0)))
/** The matrices of the CSS filter functions, applied in the order brightness, contrast, saturate, hue-rotate. */
export function colorMatrix(f: Pick<Filters, 'brightness' | 'contrast' | 'saturation' | 'hue'>): M {
  const b = f.brightness, c = f.contrast, o = 0.5 - c / 2, s = f.saturation, a = (f.hue * Math.PI) / 180, x = Math.cos(a), y = Math.sin(a)
  const sat = [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s, 0]
  const hue = [0.213 + x * 0.787 - y * 0.213, 0.715 - x * 0.715 - y * 0.715, 0.072 - x * 0.072 + y * 0.928, 0, 0.213 - x * 0.213 + y * 0.143, 0.715 + x * 0.285 + y * 0.14, 0.072 - x * 0.072 - y * 0.283, 0, 0.213 - x * 0.213 - y * 0.787, 0.715 - x * 0.715 + y * 0.715, 0.072 + x * 0.928 + y * 0.072, 0]
  return mul(hue, mul(sat, mul([c, 0, 0, o, 0, c, 0, o, 0, 0, c, o], [b, 0, 0, 0, 0, b, 0, 0, 0, 0, b, 0])))
}

const VERT = 'attribute vec2 p; varying vec2 v; void main(){ v = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }'
const COLOR = `precision mediump float; varying vec2 v; uniform sampler2D t; uniform vec4 r, g, b;
void main(){ vec4 c = texture2D(t, v); vec4 q = vec4(c.a > 0. ? c.rgb / c.a : c.rgb, 1.); gl_FragColor = vec4(clamp(vec3(dot(r, q), dot(g, q), dot(b, q)), 0., 1.) * c.a, c.a); }`
// 33 samples cover three standard deviations to each side
const BLUR = `precision mediump float; varying vec2 v; uniform sampler2D t; uniform vec2 d;
void main(){ vec4 c = vec4(0.); float n = 0.; for (int i = -16; i <= 16; i++) { float x = float(i) * .1875, w = exp(-x * x * .5); c += texture2D(t, v + d * x) * w; n += w; } gl_FragColor = c / n; }`

interface Gl { gl: WebGLRenderingContext; cv: HTMLCanvasElement | OffscreenCanvas; color: WebGLProgram; blur: WebGLProgram; tex: WebGLTexture[]; buf: WebGLFramebuffer[] }
let kit: Gl | null | undefined
function setup(): Gl | null {
  const cv = document.createElement('canvas'), gl = cv.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false })
  if (!gl) return null
  cv.addEventListener('webglcontextlost', () => { kit = undefined })
  const program = (frag: string) => {
    const p = gl.createProgram()!
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s) }
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'shader')
    return p
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  const tex = [0, 1, 2].map(() => { const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR); return t })
  return { gl, cv, color: program(COLOR), blur: program(BLUR), tex, buf: [gl.createFramebuffer()!, gl.createFramebuffer()!] }
}
let stage: HTMLCanvasElement | undefined
/** The frame with its colours changed. `blur` is in pixels of the returned picture, which is `w` pixels wide. */
export function filterFrame(f: Frame, o: Pick<Filters, 'brightness' | 'contrast' | 'saturation' | 'hue'>, blur: number, width: number): Frame {
  if (kit === undefined) try { kit = setup() } catch (e) { console.warn('No colour filters', e); kit = null }
  if (!kit) return f
  const { gl, cv, color, blur: soft, tex, buf } = kit, w = Math.max(1, Math.min(2048, f.w, Math.round(width))), h = Math.max(1, Math.round((w * f.h) / f.w))
  // through a canvas first: it accepts every kind of frame and shrinks it once
  stage ??= document.createElement('canvas'); if (stage.width !== w || stage.height !== h) { stage.width = w; stage.height = h }
  const c = stage.getContext('2d')!; c.clearRect(0, 0, w, h); c.drawImage(f.img, 0, 0, w, h)
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h }
  gl.viewport(0, 0, w, h); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.bindTexture(gl.TEXTURE_2D, tex[0]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, stage)
  const into = (i: number) => {
    if (i < 0) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); return }
    gl.bindTexture(gl.TEXTURE_2D, tex[i + 1]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, buf[i]); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex[i + 1], 0)
  }
  const m = colorMatrix(o), softly = blur > 0.2
  into(softly ? 0 : -1); gl.useProgram(color); 'rgb'.split('').forEach((k, i) => gl.uniform4fv(gl.getUniformLocation(color, k), m.slice(i * 4, i * 4 + 4))); gl.bindTexture(gl.TEXTURE_2D, tex[0]); gl.drawArrays(gl.TRIANGLES, 0, 3)
  if (softly) {
    gl.useProgram(soft); const d = gl.getUniformLocation(soft, 'd')
    into(1); gl.uniform2f(d, blur / w, 0); gl.bindTexture(gl.TEXTURE_2D, tex[1]); gl.drawArrays(gl.TRIANGLES, 0, 3)
    into(-1); gl.uniform2f(d, 0, blur / h); gl.bindTexture(gl.TEXTURE_2D, tex[2]); gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  return { img: cv, w, h }
}
