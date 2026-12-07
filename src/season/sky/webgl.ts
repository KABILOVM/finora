import { createSimSky, type FlakeKind, type MakeRenderer, type Renderer } from './sim';
import type { Sky, SkyCtx } from './types';

/**
 * «Кино» — объёмный снег на WebGL. Физика та же, что у «Живого» (sim.ts), на процессоре; видеокарта только рисует: на кадр — один буфер
 * квадратов и одна отрисовка. Хлопья нарисованы шейдером, без картинок:
 *  — глубина резкости: резкие хлопья — на среднем плане, дальний «туман» и ближние хлопья мягкие, ближние — боке с чуть более ярким
 *    краем (как у объектива);
 *  — размытие в движении: квадрат вытянут вдоль скорости, яркость делится на вытяжение — быстрое хлопье оставляет мягкий след;
 *  — край кома неровный (шум по углу), у пластинок вспыхивает блик при повороте.
 */

/** Во сколько раз частиц больше, чем ложится на блоки (~650 на экран телефона: гуще — и текст под снегом читается хуже). */
const MULT = 16;
/** Вершина: x, y (px), u, v (−1…1 внутри квадрата), альфа, размытие (0 — резко, 1 — боке), зерно формы. */
const FLOATS = 7;

const VERTEX = `
attribute vec2 aPos;
attribute vec2 aUv;
attribute float aAlpha;
attribute float aBlur;
attribute float aSeed;
uniform vec2 uSize;
varying vec2 vUv;
varying float vAlpha;
varying float vBlur;
varying float vSeed;
void main() {
  vUv = aUv;
  vAlpha = aAlpha;
  vBlur = aBlur;
  vSeed = aSeed;
  vec2 clip = aPos / uSize * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const FRAGMENT = `
precision mediump float;
uniform vec3 uColor;
varying vec2 vUv;
varying float vAlpha;
varying float vBlur;
varying float vSeed;
void main() {
  float a = atan(vUv.y, vUv.x);
  // чуть неровный край кома: у резких хлопьев заметнее, у размытых пропадает
  float d = length(vUv) * (1.0 + (0.05 * sin(a * 5.0 + vSeed) + 0.035 * sin(a * 3.0 - vSeed * 2.3)) * (1.0 - vBlur));
  float soft = mix(0.6, 0.95, vBlur);
  // размытый хлопок — мягкий диск, ярче всего в середине (светлый ободок делал из него мыльный пузырь)
  float body = 1.0 - smoothstep(1.0 - soft, 1.0, d);
  float alpha = vAlpha * body;
  gl_FragColor = vec4(uColor * alpha, alpha);
}`;

/** Виды хлопьев для физики: комья (не вращаются) и пластинки (вращаются, ловят блик). */
const KINDS: readonly FlakeKind[] = [
  { weight: 6, boost: 1, turn: false },
  { weight: 2, boost: 1.3, turn: true },
];

const glint = (angle: number): number => 0.72 + 0.28 * Math.abs(Math.sin(3 * angle)) ** 8;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

/** Цвет снега: в тёмной теме — белый с голубым, в светлой — голубой (белый на белой карточке не виден). */
const colorOf = (dark: boolean): [number, number, number] => (dark ? [0.95, 0.97, 1] : [0.55, 0.69, 0.92]);

export const webglRenderer: MakeRenderer = (canvas, ctx) => {
  const opts: WebGLContextAttributes = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' };
  const gl = (canvas.getContext('webgl2', opts) ?? canvas.getContext('webgl', opts)) as WebGLRenderingContext | null;
  if (!gl) return null;
  const vs = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  const attr = (name: string, size: number, offset: number) => {
    const loc = gl.getAttribLocation(prog, name);
    if (loc < 0) return;
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, FLOATS * 4, offset * 4);
  };
  attr('aPos', 2, 0);
  attr('aUv', 2, 2);
  attr('aAlpha', 1, 4);
  attr('aBlur', 1, 5);
  attr('aSeed', 1, 6);
  const uSize = gl.getUniformLocation(prog, 'uSize');
  const uColor = gl.getUniformLocation(prog, 'uColor');
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  let data = new Float32Array(0);
  let w = ctx.w;
  let h = ctx.h;
  const setColor = (dark: boolean) => {
    const [r, g, b] = colorOf(dark);
    gl.uniform3f(uColor, r, g, b);
  };
  setColor(ctx.dark);

  const r: Renderer = {
    kinds: () => KINDS,
    resize(nw, nh, dpr) {
      w = nw;
      h = nh;
      const scale = Math.min(dpr, 1.5);
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uSize, w, h);
    },
    theme: setColor,
    draw(p, n, dt) {
      if (data.length < n * 6 * FLOATS) data = new Float32Array(n * 6 * FLOATS);
      let o = 0;
      const put = (x: number, y: number, u: number, v: number, a: number, b: number, s: number) => {
        data[o++] = x;
        data[o++] = y;
        data[o++] = u;
        data[o++] = v;
        data[o++] = a;
        data[o++] = b;
        data[o++] = s;
      };
      for (let i = 0; i < n; i++) {
        const kind = p.kind[i]!;
        const z = p.z[i]!;
        const rad = kind === 2 ? p.size[i]! : p.size[i]! * (kind === 0 ? 1.8 : 1.35);
        const blur = kind === 2 ? 1 : Math.min(1, Math.abs(z - 0.5) * 2);
        // размытие в движении: вдоль скорости квадрат длиннее, яркость делится на вытяжение
        const vx = p.vx[i]!;
        const vy = p.vy[i]!;
        const speed = Math.hypot(vx, vy) || 1;
        const along = rad + speed * dt * 1.5;
        const stretch = along / rad;
        const ax = (vx / speed) * along;
        const ay = (vy / speed) * along;
        const px = (-vy / speed) * rad;
        const py = (vx / speed) * rad;
        const turn = KINDS[p.sprite[i]!]?.turn && kind === 1;
        // хлопья не в фокусе — бледнее: резкий средний план читается, остальное — объём
        // боке у экрана — сплошной мягкий диск, поэтому заметно бледнее: оно даёт глубину, а не закрывает текст
        const focus = kind === 1 ? 0.5 + 0.5 * (1 - blur) : kind === 2 ? 0.55 : 1;
        const alpha = (p.alpha[i]! * focus * (turn ? glint(p.angle[i]!) : 1)) / stretch;
        const cx = p.x[i]!;
        const cy = p.y[i]!;
        const seed = (i * 1.618) % 6.283;
        // два треугольника: (-1,-1) (1,-1) (1,1) и (-1,-1) (1,1) (-1,1); u — вдоль скорости, v — поперёк
        put(cx - ax - px, cy - ay - py, -1, -1, alpha, blur, seed);
        put(cx + ax - px, cy + ay - py, 1, -1, alpha, blur, seed);
        put(cx + ax + px, cy + ay + py, 1, 1, alpha, blur, seed);
        put(cx - ax - px, cy - ay - py, -1, -1, alpha, blur, seed);
        put(cx + ax + px, cy + ay + py, 1, 1, alpha, blur, seed);
        put(cx - ax + px, cy - ay + py, -1, 1, alpha, blur, seed);
      }
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, o), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, n * 6);
    },
    destroy() {
      canvas.removeEventListener('webglcontextlost', onLost);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    },
  };
  const onLost = (e: Event) => {
    e.preventDefault();
    r.onLost?.();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  return r;
};

export function createCinemaSky(ctx: SkyCtx): Sky {
  return createSimSky(ctx, webglRenderer, MULT);
}
