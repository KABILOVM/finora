import type { Rng } from '../snow/physics';

/**
 * Еловая ветка и стеклянный шар. Ветка — это ось, боковые побеги и сотни иголок: дальние тёмные, ближние светлые, каждая чуть своего
 * цвета и наклона; сверху на побегах лежит снег. Рисуется один раз, потом просто картинка.
 */

type Ctx = CanvasRenderingContext2D;
const rgb = (color: string, alpha: number): string => `rgb(${color} / ${alpha})`;

export interface FirTones {
  /** Иголки от дальних к ближним. */
  needles: readonly string[];
  wood: string;
  snow: string;
  shade: string;
}

export const FIR_TONES: Readonly<Record<'light' | 'dark', FirTones>> = {
  light: { needles: ['14 58 40', '24 84 54', '42 112 68', '78 146 88'], wood: '92 62 40', snow: '255 255 255', shade: '168 192 230' },
  dark: { needles: ['8 40 30', '18 68 46', '36 100 62', '84 150 96'], wood: '78 54 38', snow: '240 247 255', shade: '140 168 214' },
};

export interface Branch {
  /** Откуда растёт и куда смотрит, рад (0 — вправо, плюс — вниз). */
  x: number;
  y: number;
  angle: number;
  length: number;
  /** Длина иголок, px. */
  width: number;
  /** Насколько ветка прогибается, доля длины. */
  bend: number;
  /** Сколько на ней снега, 0…1. */
  snow: number;
}

/** Точка оси ветки и её направление на доле длины `t`. */
function axis(b: Branch, t: number): { x: number; y: number; a: number } {
  const along = b.length * t;
  const off = b.bend * b.length * t * t;
  const cos = Math.cos(b.angle);
  const sin = Math.sin(b.angle);
  return { x: b.x + cos * along - sin * off, y: b.y + sin * along + cos * off, a: b.angle + Math.atan(2 * b.bend * t) };
}

/** Иголки вдоль оси: слой за слоем, от тёмных задних к светлым передним. */
function needles(ctx: Ctx, b: Branch, tones: FirTones, rnd: Rng): void {
  const n = Math.round(b.length / 0.85);
  tones.needles.forEach((tone, layer) => {
    const depth = layer / (tones.needles.length - 1);
    ctx.strokeStyle = rgb(tone, 0.95);
    ctx.lineWidth = 0.95 - depth * 0.3;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const t = (i + rnd()) / n;
      const p = axis(b, t);
      // к кончику иголки короче и сильнее прижаты к оси
      const len = b.width * (1 - 0.55 * t) * (0.75 + rnd() * 0.35) * (1 - depth * 0.25);
      const side = rnd() < 0.5 ? -1 : 1;
      // ближние растут почти на зрителя, поэтому видны короче и под разными углами
      const lean = (depth > 0.6 ? 0.2 + rnd() * 0.95 : 0.55 + rnd() * 0.45) * side * (1 - 0.35 * t);
      const ex = p.x + Math.cos(p.a + lean) * len;
      const ey = p.y + Math.sin(p.a + lean) * len;
      ctx.moveTo(p.x, p.y);
      ctx.quadraticCurveTo((p.x + ex) / 2 + Math.cos(p.a) * len * 0.08, (p.y + ey) / 2 + 0.4, ex, ey);
    }
    ctx.stroke();
  });
}

export function firBranch(ctx: Ctx, b: Branch, tones: FirTones, rnd: Rng): void {
  ctx.save();
  ctx.lineCap = 'round';
  // побеги отходят попарно, к концу короче
  const twigs: Branch[] = [];
  const pairs = Math.max(1, Math.round(b.length / 22));
  for (let i = 0; i < pairs; i++) {
    const t = 0.14 + (i / pairs) * 0.66;
    for (const side of [-1, 1]) {
      const p = axis(b, t + rnd() * 0.05);
      twigs.push({ x: p.x, y: p.y, angle: p.a + side * (0.62 + rnd() * 0.2), length: b.length * (0.42 - 0.26 * t) * (0.85 + rnd() * 0.3), width: b.width * 0.82, bend: side * -0.12 + 0.08, snow: b.snow });
    }
  }
  for (const part of [...twigs, b]) {
    ctx.strokeStyle = rgb(tones.wood, 1);
    ctx.lineWidth = part === b ? 2 : 1.1;
    ctx.beginPath();
    for (let i = 0; i <= 10; i++) {
      const p = axis(part, i / 10);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    needles(ctx, part, tones, rnd);
  }
  // снег лежит комками на верхней стороне: сначала голубая тень, на ней белая верхушка
  if (b.snow > 0) {
    for (const part of [...twigs, b]) {
      const clumps = Math.round((part.length / 5) * b.snow);
      for (let i = 0; i < clumps; i++) {
        const p = axis(part, 0.08 + rnd() * 0.86);
        const r = (1.5 + rnd() * 2.1) * (part === b ? 1.15 : 0.9);
        const up = -b.width * (0.12 + rnd() * 0.22);
        const tilt = p.a > Math.PI / 2 || p.a < -Math.PI / 2 ? p.a + Math.PI : p.a;
        for (const [dy, tone, k] of [[0.7, tones.shade, 1], [0, tones.snow, 0.9]] as const) {
          ctx.fillStyle = rgb(tone, 0.94);
          ctx.beginPath();
          ctx.ellipse(p.x, p.y + up + dy, r * 1.7 * k, r * 0.78 * k, tilt * 0.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  ctx.restore();
}

/** Стеклянный шар: свет слева сверху, отражённый свет снизу справа, окно-блик, металлический колпачок с петелькой. (x, y) — центр. */
export function glassBall(ctx: Ctx, x: number, y: number, r: number, color: string, dpr: number): void {
  ctx.save();
  ctx.strokeStyle = 'rgb(214 178 96 / 0.9)';
  ctx.lineWidth = Math.max(0.6, r * 0.07);
  ctx.beginPath();
  ctx.arc(x, y - r * 1.34, r * 0.17, 0, Math.PI * 2);
  ctx.stroke();
  const cap = ctx.createLinearGradient(x - r * 0.26, 0, x + r * 0.26, 0);
  cap.addColorStop(0, 'rgb(150 112 44)');
  cap.addColorStop(0.35, 'rgb(255 236 170)');
  cap.addColorStop(1, 'rgb(140 100 38)');
  ctx.fillStyle = cap;
  ctx.fillRect(x - r * 0.24, y - r * 1.2, r * 0.48, r * 0.3);

  // тень от шара на ветке и карточке (смещение тени canvas считает в точках экрана)
  ctx.shadowColor = 'rgb(0 0 0 / 0.35)';
  ctx.shadowBlur = r * 0.6 * dpr;
  ctx.shadowOffsetY = r * 0.25 * dpr;
  ctx.fillStyle = rgb(color, 1);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.clip();
  const box = (style: CanvasGradient) => {
    ctx.fillStyle = style;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  };
  const dim = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.02);
  dim.addColorStop(0, 'rgb(255 255 255 / 0.5)');
  dim.addColorStop(0.32, 'rgb(255 255 255 / 0.06)');
  dim.addColorStop(0.7, 'rgb(0 0 0 / 0.12)');
  dim.addColorStop(1, 'rgb(0 0 0 / 0.62)');
  box(dim);
  const back = ctx.createRadialGradient(x + r * 0.42, y + r * 0.56, 0, x + r * 0.42, y + r * 0.56, r * 0.62);
  back.addColorStop(0, 'rgb(255 226 180 / 0.55)');
  back.addColorStop(1, 'rgb(255 226 180 / 0)');
  box(back);
  ctx.fillStyle = 'rgb(255 255 255 / 0.9)';
  ctx.beginPath();
  ctx.ellipse(x - r * 0.4, y - r * 0.46, r * 0.2, r * 0.12, -0.75, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
