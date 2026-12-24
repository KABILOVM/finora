/**
 * Правила игры со снегом: зачерпнуть из сугроба, скатать комок, бросить, поставить один на другой. ЧИСТЫЕ функции без страницы и
 * холста (рисует и слушает мышь play.ts). Координаты — px страницы, ось y вниз.
 */
import { COLUMN, type Cap } from '../pile';

export const BALL_MIN = 6;
export const BALL_MAX = 24;
/** Голова и туловище — только из комков не меньше этого. */
const SNOWMAN_MIN = 9;
const GRAVITY = 1400;
/** Сколько под комком остаётся от снега, px. */
const LEFTOVER = 1;

export interface Body {
  /** Центр. */
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
}

/** Верхний край блока, на котором можно лежать. */
export interface Floor {
  left: number;
  right: number;
  y: number;
}

export const area = (r: number): number => Math.PI * r * r;
export const radiusOf = (a: number): number => Math.min(BALL_MAX, Math.sqrt(Math.max(0, a) / Math.PI));

/** Забирает снег под комком радиуса `r` в точке `x` (px от левого края блока). Возвращает, сколько забрано, px². */
export function carve(cap: Cap, x: number, r: number): number {
  let taken = 0;
  const from = Math.max(0, Math.floor((x - r) / COLUMN));
  const to = Math.min(cap.h.length - 1, Math.floor((x + r) / COLUMN));
  for (let i = from; i <= to; i++) {
    const h = cap.h[i]!;
    const d = Math.abs((i + 0.5) * COLUMN - x) / r;
    if (h <= LEFTOVER || d >= 1) continue;
    // в середине комка забирается всё, к краям — меньше: ямка получается покатой
    const cut = (h - LEFTOVER) * Math.min(1, 1.8 * (1 - d * d));
    cap.h[i] = h - cut;
    taken += cut * COLUMN;
  }
  return taken;
}

/** Рассыпанный комок: `amount` px² снега ложатся горкой вокруг `x`. Горка бывает чуть выше обычного сугроба. */
export function heap(cap: Cap, x: number, amount: number): void {
  const half = Math.min(80, Math.max(24, amount / 16));
  const peak = Math.min(18, amount / half);
  const from = Math.max(0, Math.floor((x - half) / COLUMN));
  const to = Math.min(cap.h.length - 1, Math.floor((x + half) / COLUMN));
  for (let i = from; i <= to; i++) {
    const d = Math.abs((i + 0.5) * COLUMN - x) / half;
    if (d >= 1) continue;
    // чем выше уже горка, тем меньше она растёт: верхушка остаётся круглой, без плоского среза
    const max = cap.limit[i]! * 1.6;
    const room = max > 0 ? Math.max(0, 1 - cap.h[i]! / max) : 0;
    cap.h[i] = Math.max(cap.h[i]!, Math.min(max, cap.h[i]! + peak * (1 - d * d) ** 2 * room));
  }
  slump(cap, from - 8, to + 8);
}

/** Ударившись о блок сверху вниз быстрее этого (px/с), комок разбивается: бросок или долгое падение, а не скатывание с края. */
export const SMASH_SPEED = 760;
/** Упав в снег быстрее этого (px/с), комок сливается с сугробом; положенный мягко остаётся комком. */
const MERGE_SPEED = 260;
/** Снега меньше этого — сливаться не с чем. */
const MERGE_DEPTH = 3;
export const merges = (vy: number, depth: number): boolean => vy > MERGE_SPEED && depth >= MERGE_DEPTH;
/** Самый крутой склон сугроба: перепад между соседними столбиками, px. */
const REPOSE = 3;

/** Осыпание: где склон между столбиками `from`…`to` круче, чем держит снег, лишнее сползает к соседу. */
export function slump(cap: Cap, from: number, to: number): void {
  const a = Math.max(0, from);
  const b = Math.min(cap.h.length - 1, to);
  for (let pass = 0; pass < 24; pass++) {
    let moved = false;
    for (let i = a; i < b; i++) {
      const diff = cap.h[i]! - cap.h[i + 1]!;
      if (Math.abs(diff) <= REPOSE) continue;
      const [high, low] = diff > 0 ? [i, i + 1] : [i + 1, i];
      // у скруглённого угла лежать негде: туда не сыплется
      if (cap.limit[low]! <= 0) continue;
      const share = (Math.abs(diff) - REPOSE) / 2;
      cap.h[high] = cap.h[high]! - share;
      cap.h[low] = cap.h[low]! + share;
      moved = true;
    }
    if (!moved) return;
  }
}

/** Быстрее этого столкновение комков разбивает оба; медленнее — они толкаются. */
export const HIT_SPEED = 850;
/** Насколько быстро катящийся комок теряет скорость. */
const ROLL_DRAG = 1.3;
export const speed = (b: Body): number => Math.hypot(b.vx, b.vy);

/** 'air' — летит или катится, 'rest' — лежит, 'smash' — ударился о блок так, что разбился. */
export type Step = 'air' | 'rest' | 'smash';

/** Шаг полёта: комок падает, отскакивает чуть-чуть, катится и останавливается на блоке. */
export function step(b: Body, dt: number, floors: readonly Floor[]): Step {
  const before = b.y + b.r;
  b.vy += GRAVITY * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  if (b.vy < 0) return 'air';
  for (const f of floors) {
    if (b.x < f.left || b.x > f.right || before > f.y + 2 || b.y + b.r < f.y) continue;
    b.y = f.y - b.r;
    if (b.vy > SMASH_SPEED) return 'smash';
    b.vy = b.vy > 260 ? -b.vy * 0.18 : 0;
    b.vx *= Math.exp(-ROLL_DRAG * dt);
    if (Math.abs(b.vx) < 8) b.vx = 0;
    return b.vx === 0 && b.vy === 0 ? 'rest' : 'air';
  }
  return 'air';
}

/** Два комка столкнулись: расходятся и обмениваются скоростью по весу (площади). true — касались. */
export function collide(a: Body, b: Body): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const overlap = a.r + b.r - d;
  if (overlap <= 0) return false;
  const nx = d > 0 ? dx / d : 1;
  const ny = d > 0 ? dy / d : 0;
  const ma = a.r * a.r;
  const mb = b.r * b.r;
  // лёгкий отодвигается сильнее
  const ka = mb / (ma + mb);
  a.x -= nx * overlap * ka;
  a.y -= ny * overlap * ka;
  b.x += nx * overlap * (1 - ka);
  b.y += ny * overlap * (1 - ka);
  const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (closing > 0) {
    // снег вязкий: отскок слабый
    const j = (1.45 * closing) / (1 / ma + 1 / mb);
    a.vx -= (j / ma) * nx;
    a.vy -= (j / ma) * ny;
    b.vx += (j / mb) * nx;
    b.vy += (j / mb) * ny;
  }
  return true;
}

/** Комок `top` положили на комок `base`: радиусы туловища и головы снеговика или null, если не получается. */
export function stackOn(top: Body, base: Body): { body: number; head: number } | null {
  if (top.r < SNOWMAN_MIN || base.r < SNOWMAN_MIN) return null;
  const dy = base.y - top.y;
  // только сверху: подкатившийся сбоку толкает, а не запрыгивает
  if (Math.abs(top.x - base.x) > base.r || dy < base.r * 0.8 || dy > top.r + base.r + 14) return null;
  const body = Math.max(top.r, base.r, 13);
  return { body, head: Math.min(top.r, base.r, body * 0.74) };
}
