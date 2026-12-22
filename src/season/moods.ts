import { mulberry32 } from './snow/physics';
import { bead, makeBolt, paintBolt } from './water';

/**
 * Настроение поверх страницы, которому мало одного CSS: капли на стекле в дождь, молнии в грозу, снежная позёмка в метель. Каждая
 * функция наполняет свой пустой слой и возвращает остановку. Рисунок делается один раз, двигает его браузер.
 */

const TAU = Math.PI * 2;
const canvasIn = (host: HTMLElement, className: string, w: number, h: number, dpr: number): CanvasRenderingContext2D | null => {
  const c = document.createElement('canvas');
  c.className = className;
  c.width = Math.max(1, Math.round(w * dpr));
  c.height = Math.max(1, Math.round(h * dpr));
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  host.appendChild(c);
  const g = c.getContext('2d');
  g?.scale(dpr, dpr);
  return g;
};
const density = (): number => Math.min(window.devicePixelRatio || 1, 2);

/**
 * Капли на стекле: россыпь у боковых краёв экрана (середину, где читают цифры, не трогаем), несколько самых тяжёлых изредка
 * срываются и сползают вниз рывками, оставляя мокрый след.
 */
export function startGlass(host: HTMLElement, dark: boolean, heavy: boolean): () => void {
  if (typeof host.animate !== 'function') return () => undefined;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const dpr = density();
  const g = canvasIn(host, 'season-beads', w, h, dpr);
  if (!g) return () => undefined;
  const rnd = mulberry32(heavy ? 71 : 70);
  const strip = Math.min(w * 0.16, 110);
  const n = Math.round((h / 844) * (heavy ? 74 : 44));
  for (let i = 0; i < n; i++) {
    // ближе к краю — гуще; крупных мало
    const d = strip * rnd() ** 1.7;
    const r = 0.8 + 3.6 * rnd() ** 3.2;
    bead(g, rnd() < 0.5 ? d : w - d, 60 + rnd() * (h - 60), r, dark, rnd);
  }
  const running = new Set<Animation>();
  const slide = () => {
    if (document.hidden) return;
    const r = 2.6 + Math.random() * 1.6;
    const tail = 46 + Math.random() * 50;
    const d = Math.random() * strip * 0.8 + 5;
    const x = Math.random() < 0.5 ? d : w - d;
    const box = r * 4;
    const c = canvasIn(host, 'season-bead-run', box, tail + box, dpr);
    if (!c) return;
    const trail = c.createLinearGradient(0, 0, 0, tail);
    trail.addColorStop(0, dark ? 'rgb(200 220 255 / 0)' : 'rgb(90 120 180 / 0)');
    trail.addColorStop(1, dark ? 'rgb(200 220 255 / 0.26)' : 'rgb(90 120 180 / 0.2)');
    c.fillStyle = trail;
    c.fillRect(box / 2 - r * 0.55, 0, r * 1.1, tail + r);
    bead(c, box / 2, tail + r, r, dark, Math.random);
    // путь: постоит, соскользнёт, снова зацепится — и так до низа
    let y = 40 + Math.random() * h * 0.35 - tail;
    let sway = 0;
    const frames: Keyframe[] = [{ transform: `translate(${x - box / 2}px, ${y}px)`, opacity: 0 }];
    while (y < h && frames.length < 26) {
      const hold = frames.length % 2 === 1;
      y += hold ? 3 : 40 + Math.random() * 130;
      if (!hold) sway += (Math.random() - 0.5) * 7;
      frames.push({ transform: `translate(${x - box / 2 + sway}px, ${y}px)`, opacity: 1 });
    }
    const a = c.canvas.animate(frames, { duration: frames.length * (heavy ? 300 : 430), easing: 'ease-in-out', fill: 'both' });
    running.add(a);
    a.onfinish = () => {
      running.delete(a);
      c.canvas.remove();
    };
  };
  const timer = window.setInterval(slide, heavy ? 1300 : 2600);
  slide();
  return () => {
    window.clearInterval(timer);
    for (const a of running) a.cancel();
    host.replaceChildren();
  };
}

/** Перерыв между молниями, мс. Вспышка мягкая и двойная (не чаще трёх раз в секунду), чтобы не резала глаза. */
const CALM: readonly [number, number] = [7000, 17_000];

/** Гроза: изломанный разряд в верхней части экрана и отсвет на всё небо. */
export function startStorm(host: HTMLElement, dark: boolean): () => void {
  if (typeof host.animate !== 'function') return () => undefined;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const dpr = Math.min(density(), 1.5);
  const flash = document.createElement('div');
  flash.className = 'season-flash';
  host.appendChild(flash);
  const g = canvasIn(host, 'season-bolt', w, Math.round(h * 0.62), dpr);
  let timer = 0;
  let live: Animation[] = [];
  const strike = () => {
    timer = window.setTimeout(strike, CALM[0] + Math.random() * (CALM[1] - CALM[0]));
    if (document.hidden || !g) return;
    g.clearRect(0, 0, w, h);
    const x = w * (0.12 + Math.random() * 0.76);
    paintBolt(g, makeBolt(x, h * (0.34 + Math.random() * 0.22), Math.random), dark);
    flash.style.setProperty('--x', `${x}px`);
    // первый удар, провал, второй послабее и долгое угасание
    const beats = [0, 1, 0.12, 0.7, 0.3, 0];
    const offset = [0, 0.04, 0.2, 0.42, 0.6, 1];
    live = [flash, g.canvas].map((el) => el.animate(beats.map((opacity, i) => ({ opacity, offset: offset[i]! })), { duration: 900, easing: 'linear', fill: 'both' }));
  };
  timer = window.setTimeout(strike, 1600);
  return () => {
    window.clearTimeout(timer);
    for (const a of live) a.cancel();
    host.replaceChildren();
  };
}

/**
 * Лента летящего снега для метели: сотни тонких косых штрихов, сбитых в струи. Лента повторяется без шва (ширина — два одинаковых
 * куска), поэтому бежит по кругу одним сдвигом.
 */
export function paintSquall(host: HTMLElement, dark: boolean, seed: number): () => void {
  const h = host.clientHeight || 200;
  const half = Math.max(window.innerWidth, 640);
  const g = canvasIn(host, 'season-squall-tape', half * 2, h, 1);
  if (!g) return () => undefined;
  const rnd = mulberry32(seed);
  const tone = dark ? '232 241 255' : '136 168 222';
  // струи: по высоте снег идёт полосами, а не ровной сеткой
  const jets = Array.from({ length: 7 }, () => ({ y: rnd() * h, spread: 8 + rnd() * h * 0.1, bend: 5 + rnd() * 12, phase: rnd() * TAU }));
  g.lineCap = 'round';
  for (let i = 0; i < half * 0.95; i++) {
    const jet = jets[Math.floor(rnd() * jets.length)]!;
    const x = rnd() * half;
    const y = jet.y + Math.sin((x / half) * TAU + jet.phase) * jet.bend + (rnd() + rnd() + rnd() - 1.5) * jet.spread;
    const edge = Math.max(0, 1 - Math.abs(y / h - 0.5) * 2);
    const len = 5 + rnd() * 26;
    g.strokeStyle = `rgb(${tone} / ${((0.08 + 0.34 * rnd()) * Math.min(1, edge * 2.2)).toFixed(3)})`;
    g.lineWidth = 0.5 + rnd() * 1.5;
    for (const shift of [-half, 0, half]) {
      g.beginPath();
      g.moveTo(x + shift, y);
      g.lineTo(x + shift + len, y + len * 0.13);
      g.stroke();
    }
  }
  return () => host.replaceChildren();
}
