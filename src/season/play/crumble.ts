/**
 * Разрушение комка или снеговика: куски и снежная пыль разлетаются, падают, отскакивают, оседают на блок и тают в сугроб.
 * ЧИСТЫЕ функции, рисует draw.ts.
 */
import { area, type Floor } from './rules';

export interface Chunk {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  /** Сколько снега вернётся на блок, px²; у пыли — 0. */
  snow: number;
  /** Сколько секунд лежит. */
  lain: number;
}

export interface Debris {
  chunks: Chunk[];
  age: number;
}

const GRAVITY = 1400;
/** Сколько кусок лежит, пока не растает, с. */
export const MELT = 0.7;
/** Дольше этого осколки не живут, с. */
const LIFE = 2.6;

export function makeDebris(parts: readonly { x: number; y: number; r: number }[], impact: { vx: number; vy: number }, rnd: () => number): Debris {
  const chunks: Chunk[] = [];
  const throwOn = (c: { x: number; y: number; r: number }, px: number, at: number, r: number, snow: number, power: number) => {
    // кусок не начинает ниже низа комка: иначе он уже под верхом блока и провалится сквозь карточку
    const py = Math.min(at, c.y + c.r - r);
    const a = Math.atan2(py - c.y, px - c.x);
    const v = power * (0.4 + rnd());
    chunks.push({ x: px, y: py, r, snow, lain: 0, vx: Math.cos(a) * v + impact.vx * 0.35 * rnd() * 1.6, vy: Math.sin(a) * v - 90 * rnd() + Math.min(0, impact.vy) * 0.3 });
  };
  for (const p of parts) {
    const n = Math.max(7, Math.round(p.r * 0.6));
    const sizes = Array.from({ length: n }, () => 0.4 + rnd());
    const total = sizes.reduce((s, v) => s + v * v, 0);
    for (let i = 0; i < n; i++) {
      // по спирали внутри комка: куски стартуют там, где был снег
      const a = i * 2.4;
      const d = p.r * 0.75 * Math.sqrt((i + 0.5) / n);
      const share = (sizes[i]! * sizes[i]!) / total;
      throwOn(p, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, Math.max(2, p.r * Math.sqrt(share)), area(p.r) * share, 90);
    }
    for (let i = 0; i < p.r; i++) {
      const a = rnd() * Math.PI * 2;
      throwOn(p, p.x + Math.cos(a) * p.r * rnd(), p.y + Math.sin(a) * p.r * rnd(), 1 + rnd() * 1.4, 0, 170);
    }
  }
  return { chunks, age: 0 };
}

/** Шаг осколков. `land` — кусок растаял на блоке в точке x. false — всё кончилось. */
export function stepDebris(d: Debris, dt: number, floors: readonly Floor[], land: (x: number, snow: number) => void): boolean {
  d.age += dt;
  d.chunks = d.chunks.filter((c) => {
    if (c.lain > 0) {
      c.lain += dt;
      if (c.lain < MELT) return true;
      if (c.snow > 0) land(c.x, c.snow);
      return false;
    }
    const before = c.y + c.r;
    c.vy += GRAVITY * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    for (const f of floors) {
      if (c.vy < 0 || c.x < f.left || c.x > f.right || before > f.y + 2 || c.y + c.r < f.y) continue;
      if (c.vy > 160) {
        // отскок — ровно от верха блока: утопленный кусок на следующем шаге прошёл бы насквозь
        c.y = f.y - c.r;
        c.vy = -c.vy * 0.25;
        c.vx *= 0.55;
      } else {
        // улёгся: чуть утоплен в снег
        c.y = f.y - c.r * 0.6;
        c.lain = dt;
      }
      break;
    }
    return d.age < LIFE;
  });
  return d.chunks.length > 0 && d.age < LIFE;
}
