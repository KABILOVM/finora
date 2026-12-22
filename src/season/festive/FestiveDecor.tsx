import { lazy, Suspense, useEffect, useRef } from 'react';
import { isDark } from '../engine';
import { useSalute, watchMidnight } from '../salute';
import { mulberry32 } from '../snow/physics';
import { FIR_TONES, firBranch, glassBall } from './fir';

const Fireworks = lazy(() => import('./Fireworks'));

/** Цвета ламп гирлянды по порядку; лампа группы i горит на слое i, слои переливаются вразнобой. */
const LAMPS = ['255 72 64', '255 196 64', '72 214 120', '92 160 255'] as const;
/** Высота полосы гирлянды, px. */
const BAND = 46;

type Ctx = CanvasRenderingContext2D;

function canvas(host: HTMLElement, className: string, w: number, h: number): Ctx | null {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const c = document.createElement('canvas');
  c.className = className;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  host.appendChild(c);
  const g = c.getContext('2d');
  g?.scale(dpr, dpr);
  return g;
}

/** Лампочка-капля вниз от патрона; (x, y) — где патрон крепится к проводу, a — наклон. */
function lamp(g: Ctx, x: number, y: number, a: number, color: string, lit: boolean): void {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  if (lit) {
    const halo = g.createRadialGradient(0, 8.5, 1, 0, 8.5, 17);
    halo.addColorStop(0, `rgb(${color} / 0.62)`);
    halo.addColorStop(0.4, `rgb(${color} / 0.2)`);
    halo.addColorStop(1, `rgb(${color} / 0)`);
    g.fillStyle = halo;
    g.fillRect(-18, -10, 36, 37);
  } else {
    g.fillStyle = '#1f4a34';
    g.fillRect(-1.9, -0.8, 3.8, 4.6);
    g.fillStyle = 'rgb(255 255 255 / 0.25)';
    g.fillRect(-1.3, -0.6, 0.9, 4.2);
  }
  g.beginPath();
  g.moveTo(-1.6, 3.6);
  g.bezierCurveTo(-4.2, 6.6, -4, 10.8, 0, 14);
  g.bezierCurveTo(4, 10.8, 4.2, 6.6, 1.6, 3.6);
  g.closePath();
  const glass = g.createRadialGradient(0, 8, 0.2, 0, 8, 6);
  if (lit) {
    // раскалённая нить просвечивает сквозь цветное стекло
    glass.addColorStop(0, 'rgb(255 255 250)');
    glass.addColorStop(0.42, `rgb(${color} / 1)`);
    glass.addColorStop(1, `rgb(${color} / 0.92)`);
  } else {
    glass.addColorStop(0, `rgb(${color} / 0.8)`);
    glass.addColorStop(1, `rgb(${color} / 0.55)`);
  }
  g.fillStyle = glass;
  g.fill();
  if (!lit) {
    g.fillStyle = 'rgb(20 16 40 / 0.22)';
    g.fill();
  }
  g.fillStyle = 'rgb(255 255 255 / 0.85)';
  g.beginPath();
  g.ellipse(-1.5, 6.8, 0.6, 1.7, 0.3, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

function garland(host: HTMLElement, left: number, top: number, w: number, dark: boolean): void {
  const layers = [canvas(host, 'festive-wire', w, BAND), ...LAMPS.map(() => canvas(host, 'festive-glow', w, BAND))];
  const base = layers[0];
  if (!base) return;
  for (const l of layers) if (l) l.canvas.style.transform = `translate(${left}px, ${top}px)`;
  const rnd = mulberry32(12);
  // провод висит волнами между точками крепления; провис чуть разный
  const spans = Math.max(3, Math.round(w / 128));
  const step = w / spans;
  const bulbs: { x: number; y: number; a: number }[] = [];
  base.lineWidth = 1.5;
  base.lineCap = 'round';
  for (const [dy, color] of [[1.4, dark ? 'rgb(0 0 0 / 0.5)' : 'rgb(30 40 70 / 0.18)'], [0, dark ? '#2f6b4b' : '#1f5038']] as const) {
    const r = mulberry32(12);
    base.strokeStyle = color;
    base.beginPath();
    for (let i = 0; i < spans; i++) {
      const sag = 9 + r() * 5;
      base.moveTo(i * step, dy);
      base.quadraticCurveTo((i + 0.5) * step, sag * 2 + dy, (i + 1) * step, dy);
    }
    base.stroke();
  }
  for (let i = 0; i < spans; i++) {
    const sag = 9 + rnd() * 5;
    const n = Math.max(3, Math.round(step / 27));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      bulbs.push({ x: (i + t) * step, y: 4 * sag * t * (1 - t), a: (t - 0.5) * 0.5 });
    }
  }
  bulbs.forEach((b, i) => {
    const color = LAMPS[i % LAMPS.length]!;
    lamp(base, b.x, b.y, b.a, color, false);
    const g = layers[(i % LAMPS.length) + 1];
    if (g) lamp(g, b.x, b.y, b.a, color, true);
  });
}

/** Еловые ветки с шарами в верхнем углу; правая — отражение, но со своими шарами. */
function corner(host: HTMLElement, side: 'left' | 'right', x: number, top: number, k: number, dark: boolean): void {
  const w = 104 * k;
  const h = 62 * k;
  const g = canvas(host, 'festive-fir', w, h);
  if (!g) return;
  g.canvas.style.transform = `translate(${side === 'left' ? x : x - w}px, ${top}px)`;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  g.scale(k, k);
  if (side === 'right') {
    g.translate(104, 0);
    g.scale(-1, 1);
  }
  const rnd = mulberry32(side === 'left' ? 31 : 47);
  const tones = FIR_TONES[dark ? 'dark' : 'light'];
  firBranch(g, { x: -6, y: 0, angle: 0.62, length: 54, width: 12, bend: -0.1, snow: 0.55 }, tones, rnd);
  firBranch(g, { x: -8, y: 4, angle: 1.12, length: 44, width: 11, bend: -0.16, snow: 0.4 }, tones, rnd);
  firBranch(g, { x: -4, y: -1, angle: 0.14, length: 88, width: 12, bend: 0.1, snow: 0.7 }, tones, rnd);
  const [big, small] = side === 'left' ? (['204 28 42', '232 172 52'] as const) : (['36 96 196', '204 28 42'] as const);
  glassBall(g, 24, 30, 10, big, dpr * k);
  glassBall(g, 47, 23, 7, small, dpr * k);
  glassBall(g, 9, 42, 5.5, '226 232 244', dpr * k);
}

/**
 * Новогоднее убранство наверху страницы: гирлянда с цветными лампами и заснеженные еловые ветки с шарами в углах. Висит под шапкой (на
 * компьютере — у верхнего края, справа от меню) и уезжает вместе со страницей. Всё нарисовано один раз; переливаются лампы сменой
 * прозрачности четырёх слоёв. Здесь же — салют: по кнопке и в новогоднюю полночь.
 */
export default function FestiveDecor() {
  const ref = useRef<HTMLDivElement | null>(null);
  const salute = useSalute();
  useEffect(() => watchMidnight(), []);
  useEffect(() => {
    const host = ref.current;
    const main = document.getElementById('main');
    if (!host || !main) return undefined;
    let key = '';
    const paint = () => {
      const wide = window.matchMedia?.('(min-width: 768px)').matches ?? false;
      // левый край колонки страницы: на компьютере слева меню
      const column = main.parentElement?.getBoundingClientRect();
      const left = wide && column ? Math.round(column.left + parseFloat(getComputedStyle(main.parentElement!).paddingLeft || '0')) : 0;
      const right = document.documentElement.clientWidth;
      const top = wide ? 0 : Math.round(main.getBoundingClientRect().top + window.scrollY);
      const dark = isDark();
      const next = [left, right, top, dark].join();
      if (next === key || right - left < 200) return;
      key = next;
      host.replaceChildren();
      garland(host, left, top, right - left, dark);
      const k = wide ? 1.5 : 0.84;
      corner(host, 'left', left, top, k, dark);
      corner(host, 'right', right, top, k, dark);
    };
    paint();
    // шапка меняет высоту между страницами
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(paint);
    ro?.observe(main);
    const header = document.querySelector('header');
    if (header) ro?.observe(header);
    window.addEventListener('resize', paint);
    window.addEventListener('finora-theme-change', paint);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', paint);
      window.removeEventListener('finora-theme-change', paint);
    };
  }, []);
  return (
    <>
      <div ref={ref} />
      {salute && (
        <Suspense fallback={null}>
          <Fireworks key={salute.id} salute={salute} />
        </Suspense>
      )}
    </>
  );
}
