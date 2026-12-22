import type { Rng } from './snow/physics';

/**
 * Живое: листья четырёх деревьев, лепестки и цветок абрикоса, семечко одуванчика. Рисуются один раз в маленькую картинку (sprites.ts).
 * Размер на экране — около 20 px, поэтому узнаваемость держится на силуэте и на перепаде цвета внутри листа, а не на мелочах.
 */

type Ctx = CanvasRenderingContext2D;
type Pt = readonly [number, number];
const rgb = (color: string, alpha: number): string => `rgb(${color} / ${alpha})`;

/** Правая половина контура от черешка (низ) до верхушки, в долях радиуса; левая — её отражение. */
const MAPLE: readonly Pt[] = [[0.05, 0.5], [0.34, 0.62], [0.33, 0.44], [0.74, 0.4], [0.62, 0.2], [1, -0.08], [0.78, -0.13], [0.84, -0.4], [0.5, -0.24], [0.27, -0.2], [0.42, -0.54], [0.25, -0.56], [0.17, -0.8], [0, -1]];
const BIRCH: readonly Pt[] = [[0.1, 0.66], [0.46, 0.5], [0.44, 0.4], [0.62, 0.28], [0.56, 0.18], [0.62, 0.02], [0.52, -0.06], [0.52, -0.22], [0.4, -0.3], [0.36, -0.48], [0.24, -0.54], [0.16, -0.76], [0, -1]];
const OAK: readonly Pt[] = [[0.08, 0.8], [0.26, 0.66], [0.2, 0.52], [0.44, 0.42], [0.46, 0.26], [0.24, 0.16], [0.54, 0.04], [0.56, -0.14], [0.28, -0.2], [0.48, -0.36], [0.46, -0.54], [0.24, -0.54], [0.3, -0.76], [0.2, -0.92], [0, -1]];
const WILLOW: readonly Pt[] = [[0.12, 0.7], [0.25, 0.36], [0.28, 0], [0.22, -0.4], [0.1, -0.78], [0, -1]];

export interface Tree {
  half: readonly Pt[];
  /** Скруглять ли контур: у дуба лопасти круглые, у клёна острые. */
  round: boolean;
  /** Куда идут боковые жилки: концы в долях радиуса (правая сторона), начало — на средней жилке. */
  veins: readonly (readonly [number, Pt])[];
  /** Цвета: середина, край, жилки. */
  tones: readonly (readonly [string, string, string])[];
}

export const TREES: Readonly<Record<'maple' | 'birch' | 'oak' | 'willow', Tree>> = {
  maple: {
    half: MAPLE,
    round: false,
    veins: [[0.44, [0.68, 0.36]], [0.44, [0.9, -0.08]], [0.44, [0.76, -0.34]]],
    tones: [
      ['236 128 40', '188 52 26', '255 206 120'],
      ['206 58 40', '132 24 28', '250 150 110'],
    ],
  },
  birch: {
    half: BIRCH,
    round: false,
    veins: [[0.4, [0.5, 0.16]], [0.12, [0.48, -0.1]], [-0.16, [0.36, -0.36]]],
    tones: [
      ['250 206 72', '214 146 28', '255 238 160'],
      ['222 196 74', '168 140 40', '250 236 150'],
    ],
  },
  oak: {
    half: OAK,
    round: true,
    veins: [[0.56, [0.38, 0.34]], [0.24, [0.46, -0.04]], [-0.12, [0.38, -0.44]]],
    tones: [
      ['190 122 58', '122 70 34', '232 180 112'],
      ['168 92 40', '102 52 26', '222 156 90'],
    ],
  },
  willow: { half: WILLOW, round: true, veins: [[0.3, [0.2, 0.06]], [-0.1, [0.18, -0.32]]], tones: [['206 190 84', '146 134 50', '240 232 160']] },
};

function outline(ctx: Ctx, half: readonly Pt[], r: number, round: boolean): void {
  const pts: Pt[] = [...half, ...half.slice(0, -1).reverse().map(([x, y]): Pt => [-x, y])];
  ctx.beginPath();
  if (!round) {
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x * r, y * r) : ctx.lineTo(x * r, y * r)));
  } else {
    const mid = (a: Pt, b: Pt): Pt => [((a[0] + b[0]) / 2) * r, ((a[1] + b[1]) / 2) * r];
    const first = mid(pts[pts.length - 1]!, pts[0]!);
    ctx.moveTo(first[0], first[1]);
    pts.forEach((p, i) => {
      const m = mid(p, pts[(i + 1) % pts.length]!);
      ctx.quadraticCurveTo(p[0] * r, p[1] * r, m[0], m[1]);
    });
  }
  ctx.closePath();
}

/** Лист дерева: верхушкой вверх. Середина ярче, край темнее и суше, одна половина в тени, вдоль жилок — светлые линии. */
export function treeLeaf(ctx: Ctx, tree: Tree, r: number, tone: number): void {
  const [mid, edge, vein] = tree.tones[tone % tree.tones.length]!;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // черешок чуть изогнут
  ctx.strokeStyle = rgb(edge, 1);
  ctx.lineWidth = r * 0.09;
  ctx.beginPath();
  ctx.moveTo(0, r * 0.5);
  ctx.quadraticCurveTo(r * 0.02, r * 0.9, r * 0.16, r * 1.22);
  ctx.stroke();

  const g = ctx.createRadialGradient(-r * 0.12, r * 0.05, 0, 0, 0, r * 1.05);
  g.addColorStop(0, rgb(mid, 1));
  g.addColorStop(0.45, rgb(mid, 1));
  g.addColorStop(1, rgb(edge, 1));
  ctx.fillStyle = g;
  outline(ctx, tree.half, r, tree.round);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = rgb(edge, 0.34);
  ctx.fillRect(0, -r * 1.1, r * 1.1, r * 2.2);
  ctx.restore();

  ctx.strokeStyle = rgb(vein, 0.75);
  ctx.lineWidth = r * 0.06;
  ctx.beginPath();
  ctx.moveTo(0, r * 0.55);
  ctx.lineTo(0, -r * 0.82);
  for (const [from, [x, y]] of tree.veins) {
    for (const side of [-1, 1]) {
      ctx.moveTo(0, from * r);
      ctx.lineTo(side * x * r, y * r);
    }
  }
  ctx.stroke();
}

/** Лепесток: чашечкой, с выемкой на конце; у основания розовее, край почти белый и просвечивает, вдоль — тонкие прожилки. */
export function petal(ctx: Ctx, r: number, base: string, tip: string): void {
  const shape = () => {
    ctx.beginPath();
    ctx.moveTo(0, r);
    ctx.bezierCurveTo(-r * 0.5, r * 0.62, -r * 0.98, -r * 0.2, -r * 0.62, -r * 0.72);
    ctx.quadraticCurveTo(-r * 0.36, -r * 1.02, 0, -r * 0.7);
    ctx.quadraticCurveTo(r * 0.36, -r * 1.02, r * 0.62, -r * 0.72);
    ctx.bezierCurveTo(r * 0.98, -r * 0.2, r * 0.5, r * 0.62, 0, r);
    ctx.closePath();
  };
  const g = ctx.createLinearGradient(0, r, 0, -r);
  g.addColorStop(0, rgb(base, 1));
  g.addColorStop(0.4, rgb(tip, 0.98));
  g.addColorStop(1, rgb(tip, 0.92));
  ctx.fillStyle = g;
  shape();
  ctx.fill();
  // вогнутость: один бок в тени, на другом свет
  ctx.save();
  ctx.clip();
  const side = ctx.createLinearGradient(-r, 0, r, 0);
  side.addColorStop(0, 'rgb(255 255 255 / 0.55)');
  side.addColorStop(0.45, 'rgb(255 255 255 / 0)');
  side.addColorStop(1, rgb(base, 0.6));
  ctx.fillStyle = side;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();
  ctx.strokeStyle = rgb(base, 0.45);
  ctx.lineWidth = r * 0.05;
  ctx.beginPath();
  for (const x of [-0.3, 0, 0.3]) {
    ctx.moveTo(0, r * 0.9);
    ctx.quadraticCurveTo(r * x * 0.9, r * 0.2, r * x, -r * 0.45);
  }
  ctx.stroke();
}

/** Целый цветок абрикоса: пять лепестков, красноватая серединка и тычинки. Летит редко, среди лепестков. */
export function blossom(ctx: Ctx, r: number, base: string, tip: string): void {
  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI * 2) / 5);
    ctx.translate(0, -r * 0.55);
    petal(ctx, r * 0.5, base, tip);
    ctx.restore();
  }
  ctx.fillStyle = rgb('196 58 96', 0.9);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.13, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgb('176 52 92', 0.7);
  ctx.fillStyle = rgb('250 206 84', 1);
  ctx.lineWidth = r * 0.03;
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.2;
    const d = r * (i % 2 ? 0.3 : 0.38);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(Math.cos(a) * d, Math.sin(a) * d, r * 0.055, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Семечко одуванчика: сверху раскрытый зонтик тонких волосков, под ним стебелёк и семечко. Летит зонтиком вверх. */
export function dandelion(ctx: Ctx, r: number, thread: string, seedColor: string, rnd: Rng): void {
  const top = -r * 0.1;
  ctx.lineCap = 'round';
  ctx.strokeStyle = rgb(thread, 0.8);
  ctx.lineWidth = r * 0.045;
  ctx.beginPath();
  ctx.moveTo(0, top);
  ctx.quadraticCurveTo(r * 0.05, r * 0.35, 0, r * 0.74);
  ctx.stroke();
  // волоски: веер на полсферы, у краёв ниже и короче — так видно, что зонтик объёмный
  const n = 22;
  for (let i = 0; i <= n; i++) {
    const a = -Math.PI / 2 + (i / n - 0.5) * Math.PI * 1.06 + (rnd() - 0.5) * 0.08;
    const len = r * (0.74 + rnd() * 0.16);
    const x = Math.cos(a) * len;
    const y = top + Math.sin(a) * len * 0.86;
    ctx.strokeStyle = rgb(thread, 0.45 + rnd() * 0.3);
    ctx.lineWidth = r * 0.03;
    ctx.beginPath();
    ctx.moveTo(0, top);
    ctx.quadraticCurveTo(x * 0.5, top + (y - top) * 0.62, x, y);
    // пушок на конце волоска
    for (const s of [-0.5, 0.5]) {
      ctx.moveTo(x * 0.86, top + (y - top) * 0.86);
      ctx.lineTo(x * 0.86 + Math.cos(a + s) * r * 0.15, top + (y - top) * 0.86 + Math.sin(a + s) * r * 0.15);
    }
    ctx.stroke();
  }
  ctx.fillStyle = rgb(seedColor, 1);
  ctx.beginPath();
  ctx.ellipse(0, r * 0.84, r * 0.06, r * 0.15, 0, 0, Math.PI * 2);
  ctx.fill();
}
