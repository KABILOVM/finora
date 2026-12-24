/**
 * «Спокойный» снег для компьютера: мелкие круглые точки, как в настольных приложениях. Один холст, 30 кадров в секунду, в кадре
 * стираются и рисуются только сами точки: ни картинок, ни физики, ни WebGL. Включается в режиме «Авто» там, где из снега можно
 * лепить (engine.ts).
 */
import { isSnowSeason } from '../presets';
import type { Lander, Sky, SkyCtx } from './types';

interface Dot {
  x: number;
  y: number;
  before: number;
  r: number;
  vx: number;
  vy: number;
}

const FRAME_MS = 1000 / 30;
const rand = (a: number, b: number): number => a + Math.random() * (b - a);
export const dotCount = (w: number, h: number): number => Math.max(30, Math.min(90, Math.round((w * h) / 16_000)));

export function createDotSky(ctx: SkyCtx): Sky {
  const { host, preset } = ctx;
  let { w, h, dpr, dark } = ctx;
  const snow = isSnowSeason(ctx.season);
  const canvas = document.createElement('canvas');
  canvas.className = 'season-canvas';
  host.appendChild(canvas);
  const g = canvas.getContext('2d');
  const dots: Dot[] = [];
  let timer = 0;
  let last = 0;

  const launch = (d: Dot, anywhere: boolean) => {
    d.r = rand(1, 2.3);
    d.vx = rand(preset.vx[0], preset.vx[1]);
    d.vy = rand(preset.vy[0], preset.vy[1]) * (0.6 + d.r / 4);
    d.x = rand(0, w);
    d.y = anywhere ? rand(0, h) : -8;
    d.before = d.y;
  };
  const wipe = (d: Dot) => g?.clearRect(d.x - d.r - 1, d.y - d.r - 1, d.r * 2 + 2, d.r * 2 + 2);
  const draw = () => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!g) return;
    for (const d of dots) wipe(d);
    g.fillStyle = dark ? 'rgb(236 241 250 / 0.75)' : 'rgb(130 162 216 / 0.75)';
    g.beginPath();
    for (const d of dots) {
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.y > h + 8 || d.x < -40 || d.x > w + 40) launch(d, false);
      g.moveTo(d.x + d.r, d.y);
      g.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    }
    g.fill();
  };
  const run = () => {
    window.clearInterval(timer);
    last = performance.now();
    timer = window.setInterval(draw, FRAME_MS);
  };
  const fit = () => {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    g?.setTransform(dpr, 0, 0, dpr, 0, 0);
    const want = snow ? dotCount(w, h) : 0;
    dots.length = Math.min(dots.length, want);
    while (dots.length < want) {
      const d: Dot = { x: 0, y: 0, before: 0, r: 1, vx: 0, vy: 0 };
      launch(d, true);
      dots.push(d);
    }
  };
  fit();
  run();
  const landing: Lander[] = [];
  return {
    resize(nw, nh, ndpr) {
      w = nw;
      h = nh;
      dpr = ndpr;
      fit();
    },
    theme(next) {
      dark = next;
    },
    scroll() {},
    landers() {
      landing.length = 0;
      dots.forEach((d, id) => {
        landing.push({ id, x: d.x, y: d.y, before: d.before, size: d.r + 1, sprite: 0 });
        d.before = d.y;
      });
      return landing;
    },
    respawn(id) {
      const d = dots[id];
      if (!d) return;
      wipe(d);
      launch(d, false);
    },
    pause() {
      window.clearInterval(timer);
    },
    resume: run,
    stop() {
      window.clearInterval(timer);
      canvas.remove();
      dots.length = 0;
    },
  };
}
