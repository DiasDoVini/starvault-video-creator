// Green screen. One colour of a picture becomes transparent, on the graphics card, the same way in the preview and in the file.
import type { Chroma } from '../model/types'
import type { Frame } from './render'

const VERT = 'attribute vec2 p; varying vec2 v; void main(){ v = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }'
// Colour is compared without its brightness, so shadows on the screen go too. A grey key has no colour, and then brightness counts.
const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v; uniform sampler2D t; uniform vec3 key; uniform vec3 how; // tolerance, softness, spill
vec3 ycc(vec3 c){ return vec3(dot(c, vec3(.299, .587, .114)), dot(c, vec3(-.168736, -.331264, .5)), dot(c, vec3(.5, -.418688, -.081312))); }
void main(){
  vec4 px = texture2D(t, v); vec3 c = ycc(px.a > 0. ? px.rgb / px.a : px.rgb), k = ycc(key);
  float strong = length(k.yz), grey = 1. - smoothstep(.04, .14, strong), far = length(vec3((c.x - k.x) * grey, c.yz - k.yz));
  float a = smoothstep(how.x * .5, how.x * .5 + max(.004, how.y * .5), far);
  if (strong > .04) { // light of the screen on the person: take its hue away where it leads
    vec2 d = k.yz / strong; float along = dot(c.yz, d), side = abs(dot(c.yz, vec2(-d.y, d.x)));
    c.yz -= d * max(0., along - side * .7) * how.z;
  }
  vec3 rgb = clamp(vec3(c.x + 1.402 * c.z, c.x - .344136 * c.y - .714136 * c.z, c.x + 1.772 * c.y), 0., 1.);
  a *= px.a; gl_FragColor = vec4(rgb * a, a);
}`

interface Kit { gl: WebGLRenderingContext; cv: HTMLCanvasElement; key: WebGLUniformLocation | null; how: WebGLUniformLocation | null }
let kit: Kit | null | undefined, stage: HTMLCanvasElement | undefined, misses = 0
const watchers = new Set<() => void>()
/** Calls back when the graphics card comes back after being lost, so the picture can be painted again. */
export const onChroma = (fn: () => void) => { watchers.add(fn); return () => { watchers.delete(fn) } }
const tell = () => watchers.forEach(f => f())

function setup(): Kit | null {
  const cv = document.createElement('canvas'), gl = cv.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false, depth: false })
  if (!gl) return null
  cv.addEventListener('webglcontextlost', () => { if (kit?.cv === cv) { kit = undefined; tell() } })
  const p = gl.createProgram()!
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s) }
  gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'shader')
  gl.useProgram(p)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR)
  return { gl, cv, key: gl.getUniformLocation(p, 'key'), how: gl.getUniformLocation(p, 'how') }
}
function ready(): Kit | null {
  if (kit && kit.gl.isContextLost()) kit = undefined
  if (kit === undefined) {
    try { kit = setup() } catch (e) { console.warn('No green screen', e); kit = null }
    if (kit?.gl.isContextLost()) { kit = undefined; return null } // the card is still away, so the next frame tries again
  }
  return kit
}
/** Whether this browser can remove a background right now. */
export const canKey = () => !!ready()
/** How many pictures were drawn with their background still there. An export stops when this grows. */
export const missed = () => misses

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
/** The picture without its key colour. When the graphics card is not available the picture comes back whole, and missed() counts it. */
export function keyFrame(f: Frame, o: Chroma): Frame {
  const k = ready()
  if (!k) { misses++; return f }
  // always at the size of the source, never at the size of the output, so a small preview and a large file have the same edges
  const { gl, cv } = k, r = Math.min(1, 2048 / Math.max(f.w, f.h)), w = Math.max(1, Math.round(f.w * r)), h = Math.max(1, Math.round(f.h * r))
  stage ??= document.createElement('canvas'); if (stage.width !== w || stage.height !== h) { stage.width = w; stage.height = h }
  const c = stage.getContext('2d')!; c.clearRect(0, 0, w, h); c.drawImage(f.img, 0, 0, w, h)
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h }
  gl.viewport(0, 0, w, h); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, stage)
  gl.uniform3fv(k.key, rgb(o.color)); gl.uniform3f(k.how, o.tolerance, o.softness, o.spill)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  if (gl.isContextLost()) { kit = undefined; misses++; return f }
  return { img: cv, w, h }
}

/** The colour of a small spot of a picture, in fractions of it. It reads pixels, so it is for a tap and never for every frame. */
export function colorAt(f: Frame, x: number, y: number): string {
  const n = 5, cv = document.createElement('canvas'); cv.width = cv.height = n
  const c = cv.getContext('2d', { willReadFrequently: true })!, s = Math.max(n, Math.min(f.w, f.h) / 120)
  c.drawImage(f.img, Math.min(f.w - s, Math.max(0, x * f.w - s / 2)), Math.min(f.h - s, Math.max(0, y * f.h - s / 2)), s, s, 0, 0, n, n)
  const d = c.getImageData(0, 0, n, n).data, sum = [0, 0, 0]
  for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) sum[j] += d[i + j]
  return `#${sum.map(v => Math.round(v / (n * n)).toString(16).padStart(2, '0')).join('')}`
}
/** A first guess of the background: the colour the upper corners share, or null when they have none. */
export function guessKey(f: Frame): string | null {
  const spots = [[0.03, 0.04], [0.97, 0.04], [0.03, 0.3], [0.97, 0.3]].map(([x, y]) => colorAt(f, x, y)), full = (c: string) => { const v = rgb(c); return Math.max(...v) - Math.min(...v) }
  const best = spots.map(c => ({ c, like: spots.filter(o => Math.hypot(...rgb(o).map((v, i) => v - rgb(c)[i])) < 0.25).length })).filter(q => full(q.c) > 0.2).sort((a, b) => b.like - a.like)[0]
  return best && best.like > 1 ? best.c : null
}
