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
}

/** Быстрее этого (px/с) комок при ударе разбивается. Положенный с высоты ладони — нет. */
export const SMASH_SPEED = 520;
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
    if (speed(b) > SMASH_SPEED) return 'smash';
    b.vy = b.vy > 260 ? -b.vy * 0.18 : 0;
    b.vx *= Math.max(0, 1 - 9 * dt);
    if (Math.abs(b.vx) < 4) b.vx = 0;
    return b.vx === 0 && b.vy === 0 ? 'rest' : 'air';
  }
  return 'air';
}

/** Комок `top` положили на комок `base`: радиусы туловища и головы снеговика или null, если не получается. */
export function stackOn(top: Body, base: Body): { body: number; head: number } | null {
  if (top.r < SNOWMAN_MIN || base.r < SNOWMAN_MIN) return null;
  const dy = base.y - top.y;
  if (Math.abs(top.x - base.x) > base.r || dy < 0 || dy > top.r + base.r + 14) return null;
  const body = Math.max(top.r, base.r, 13);
  return { body, head: Math.min(top.r, base.r, body * 0.74) };
}
