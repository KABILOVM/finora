import type { Rng } from './snow/physics';

/** Вода и гроза: капля в полёте, всплеск на краю блока, капли на стекле и молния. Каждая картинка рисуется один раз. */

type Ctx = CanvasRenderingContext2D;
const rgb = (color: string, alpha: number): string => `rgb(${color} / ${alpha})`;

/** Капля в полёте, как её видит глаз: тонкий росчерк, прозрачный с хвоста, со светлой жилкой внутри. Голова справа. */
export function streak(ctx: Ctx, r: number, color: string, light: string): void {
  for (const [width, tint, k] of [[0.13, color, 0.75], [0.05, light, 0.9]] as const) {
    const g = ctx.createLinearGradient(-r, 0, r, 0);
    g.addColorStop(0, rgb(tint, 0));
    g.addColorStop(0.55, rgb(tint, 0.35 * k));
    g.addColorStop(0.94, rgb(tint, k));
    g.addColorStop(1, rgb(tint, k * 0.6));
    ctx.fillStyle = g;
    ctx.beginPath();
    // клин: к голове капля толще
    ctx.moveTo(-r, 0);
    ctx.lineTo(r * 0.9, -r * width * 0.5);
    ctx.quadraticCurveTo(r, 0, r * 0.9, r * width * 0.5);
    ctx.closePath();
    ctx.fill();
  }
}

/** Всплеск: лента кадров. Размер кадра, px, и их число. */
export const SPLASH = { w: 34, h: 20, frames: 9 } as const;

/**
 * Лента кадров всплеска: капля ударилась о край — кольцо воды расходится, вверх вылетает корона мелких брызг и по дуге падает.
 * Кадры меняет одна анимация сдвига ленты (steps), поэтому всплеск ничего не стоит, сколько бы их ни было.
 */
export function splashStrip(dark: boolean, dpr: number, rnd: Rng): HTMLCanvasElement | null {
  const { w, h, frames } = SPLASH;
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * frames * dpr);
  c.height = Math.ceil(h * dpr);
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.scale(dpr, dpr);
  const body = dark ? '206 226 255' : '70 108 176';
  const light = dark ? '255 255 255' : '150 184 236';
  const base = h - 4;
  const drops = Array.from({ length: 7 }, (_, i) => ({ vx: (i / 6 - 0.5) * 22 + (rnd() - 0.5) * 5, vy: 15 + rnd() * 14, r: 0.55 + rnd() * 0.65 }));
  for (let f = 0; f < frames; f++) {
    const t = f / (frames - 1);
    const cx = w * f + w / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(w * f, 0, w, h);
    ctx.clip();
    ctx.strokeStyle = rgb(body, 0.75 * (1 - t));
    ctx.lineWidth = 1.1 * (1 - t * 0.6);
    ctx.beginPath();
    ctx.ellipse(cx, base, 2 + 12 * Math.sqrt(t), 0.8 + 2.6 * Math.sqrt(t), 0, 0, Math.PI * 2);
    ctx.stroke();
    for (const d of drops) {
      const y = base - d.vy * t + 30 * t * t;
      if (y > base + 1) continue;
      ctx.fillStyle = rgb(d.r > 0.9 ? light : body, 0.95 * (1 - t * 0.7));
      ctx.beginPath();
      ctx.ellipse(cx + d.vx * t, y, d.r, d.r * 1.25, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  return c;
}

/**
 * Капля на стекле. Она — маленькая линза и показывает мир перевёрнутым: сверху тёмная, снизу светлая; плюс блик и тонкая тень.
 * Форма неровная, внизу тяжелее.
 */
export function bead(ctx: Ctx, x: number, y: number, r: number, dark: boolean, rnd: Rng): void {
  const sx = 0.86 + rnd() * 0.2;
  const shape = (k: number, dy: number) => {
    ctx.beginPath();
    ctx.moveTo(x, y - r * 1.12 * k + dy);
    ctx.bezierCurveTo(x + r * sx * k, y - r * 0.95 * k + dy, x + r * 1.12 * sx * k, y + r * 0.95 * k + dy, x, y + r * 1.02 * k + dy);
    ctx.bezierCurveTo(x - r * 1.12 * sx * k, y + r * 0.95 * k + dy, x - r * sx * k, y - r * 0.95 * k + dy, x, y - r * 1.12 * k + dy);
    ctx.closePath();
  };
  ctx.fillStyle = dark ? 'rgb(0 0 0 / 0.35)' : 'rgb(40 60 110 / 0.2)';
  shape(1.05, r * 0.18);
  ctx.fill();
  const g = ctx.createLinearGradient(0, y - r, 0, y + r);
  if (dark) {
    g.addColorStop(0, 'rgb(8 14 34 / 0.62)');
    g.addColorStop(0.55, 'rgb(120 150 210 / 0.3)');
    g.addColorStop(1, 'rgb(226 238 255 / 0.72)');
  } else {
    g.addColorStop(0, 'rgb(74 98 156 / 0.5)');
    g.addColorStop(0.5, 'rgb(170 194 236 / 0.3)');
    g.addColorStop(1, 'rgb(255 255 255 / 0.92)');
  }
  ctx.fillStyle = g;
  shape(1, 0);
  ctx.fill();
  ctx.fillStyle = 'rgb(255 255 255 / 0.95)';
  ctx.beginPath();
  ctx.ellipse(x - r * 0.32, y - r * 0.5, r * 0.2, r * 0.13, -0.5, 0, Math.PI * 2);
  ctx.fill();
}

/** Ветвь молнии: ломаная из точек и толщина. */
export interface Bolt {
  points: (readonly [number, number])[];
  width: number;
}

/**
 * Молния от (x, 0) вниз до глубины `depth`: отрезок делится пополам, середина каждый раз сдвигается вбок — получается настоящий
 * изломанный разряд. От главного ствола отходят ветви: тоньше, короче, всегда вниз.
 */
export function makeBolt(x: number, depth: number, rnd: Rng): Bolt[] {
  const crack = (ax: number, ay: number, bx: number, by: number, rough: number): (readonly [number, number])[] => {
    let pts: (readonly [number, number])[] = [[ax, ay], [bx, by]];
    let amp = Math.hypot(bx - ax, by - ay) * rough;
    for (let n = 0; n < 6; n++) {
      const next: (readonly [number, number])[] = [pts[0]!];
      for (let i = 1; i < pts.length; i++) {
        const [px, py] = pts[i - 1]!;
        const [qx, qy] = pts[i]!;
        next.push([(px + qx) / 2 + (rnd() - 0.5) * amp, (py + qy) / 2 + (rnd() - 0.5) * amp * 0.35], [qx, qy]);
      }
      pts = next;
      amp *= 0.54;
    }
    return pts;
  };
  const trunk = crack(x, -10, x + (rnd() - 0.5) * depth * 0.5, depth, 0.3);
  const out: Bolt[] = [{ points: trunk, width: 2.6 }];
  for (let i = 0; i < 5; i++) {
    const from = trunk[Math.floor(trunk.length * (0.15 + 0.13 * i + rnd() * 0.08))]!;
    const len = depth * (0.16 + rnd() * 0.22) * (1 - i * 0.1);
    const side = rnd() < 0.5 ? -1 : 1;
    out.push({ points: crack(from[0], from[1], from[0] + side * len * (0.5 + rnd() * 0.5), from[1] + len, 0.28), width: 0.9 + rnd() * 0.5 });
  }
  return out;
}

/** Рисует молнию: широкое фиолетово-голубое свечение, потом раскалённая белая жила. */
export function paintBolt(ctx: Ctx, bolt: readonly Bolt[], dark: boolean): void {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const glow = dark ? '150 170 255' : '96 112 235';
  for (const [k, style] of [[9, rgb(glow, 0.1)], [4, rgb(glow, 0.28)], [1, dark ? 'rgb(250 252 255 / 0.98)' : 'rgb(255 255 255 / 1)']] as const) {
    ctx.strokeStyle = style;
    for (const b of bolt) {
      ctx.lineWidth = b.width * k;
      ctx.beginPath();
      b.points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
    }
  }
}
