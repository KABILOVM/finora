import type { Rng } from '../snow/physics';

/**
 * Физика салюта, без страницы и холста: ракеты, разрывы, искры и дым. Искра летит как настоящая: резко стартует, воздух её быстро
 * тормозит (тем сильнее, чем быстрее), потом она падает и гаснет. Рисует всё это Fireworks.tsx.
 */

export type ShellKind = 'peony' | 'chrysanthemum' | 'willow' | 'ring' | 'palm' | 'crackle';
export const SHELL_KINDS: readonly ShellKind[] = ['peony', 'chrysanthemum', 'willow', 'ring', 'palm', 'crackle'];

/** Цвета настоящих составов: стронций, медь, барий, магний, натрий, железо. */
export const COLORS = ['255 72 72', '88 158 255', '92 236 140', '255 246 232', '255 190 72', '214 120 255', '255 120 190'] as const;
const GOLD = '255 196 104';

export interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  color: string;
  size: number;
  /** Торможение воздухом, 1/с, и сила тяжести, px/с². */
  drag: number;
  gravity: number;
  /** Длина хвоста, с: насколько далеко назад тянется светящийся след. */
  tail: number;
  /** Мерцает перед тем, как погаснуть. */
  twinkle: boolean;
  /** Искра надписи: куда встать; до HOLD с она стоит на месте, потом осыпается. */
  to?: { fromX: number; fromY: number; x: number; y: number };
}

export interface Rocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** На какой высоте разорвётся. */
  top: number;
  kind: ShellKind;
  color: string;
  power: number;
  /** Вместо обычного разрыва — надпись: точки букв относительно места разрыва. */
  text?: readonly (readonly [number, number])[];
}

export interface Puff {
  x: number;
  y: number;
  r: number;
  age: number;
  color: string;
}

export interface Flash {
  x: number;
  y: number;
  age: number;
  color: string;
  power: number;
}

export interface Show {
  w: number;
  h: number;
  rockets: Rocket[];
  sparks: Spark[];
  smoke: Puff[];
  flashes: Flash[];
}

/** Больше искр разом не бывает: телефон должен успевать их рисовать. */
export const MAX_SPARKS = 1500;
const LIFT = 420;
const SPREAD = 0.9;
const HOLD = 2.1;
export const PUFF_LIFE = 3.4;
export const FLASH_LIFE = 0.5;

export const makeShow = (w: number, h: number): Show => ({ w, h, rockets: [], sparks: [], smoke: [], flashes: [] });

export const quiet = (s: Show): boolean => s.rockets.length === 0 && s.sparks.length === 0;

export interface Launch {
  /** Где разорвётся, px; не задано — случайно в верхней части неба. */
  x?: number;
  y?: number;
  kind?: ShellKind;
  color?: string;
  power?: number;
  text?: Rocket['text'];
}

const pick = <T>(list: readonly T[], rnd: Rng): T => list[Math.min(list.length - 1, Math.floor(rnd() * list.length))]!;

/** Ракета с земли: начальная скорость такая, чтобы долететь ровно до места разрыва. */
export function launch(s: Show, l: Launch, rnd: Rng): void {
  const x = l.x ?? s.w * (0.14 + rnd() * 0.72);
  const top = Math.max(40, Math.min(s.h * 0.72, l.y ?? s.h * (0.14 + rnd() * 0.3)));
  const from = Math.min(s.w - 8, Math.max(8, x + (rnd() - 0.5) * s.w * 0.16));
  const rise = s.h + 6 - top;
  const vy = Math.sqrt(2 * LIFT * rise);
  s.rockets.push({ x: from, y: s.h + 6, vx: ((x - from) * LIFT) / vy, vy: -vy, top, kind: l.kind ?? pick(SHELL_KINDS, rnd), color: l.color ?? pick(COLORS, rnd), power: l.power ?? 0.85 + rnd() * 0.3, ...(l.text ? { text: l.text } : {}) });
}

function add(s: Show, spark: Partial<Spark> & Pick<Spark, 'x' | 'y' | 'vx' | 'vy' | 'life' | 'color'>): void {
  if (s.sparks.length >= MAX_SPARKS) return;
  s.sparks.push({ age: 0, size: 1.5, drag: 1.7, gravity: 62, tail: 0.07, twinkle: false, ...spark });
}

/** Направление на шаре: разрыв объёмный, поэтому к середине искр больше, а край чёткий. */
function sphere(i: number, n: number, rnd: Rng): [number, number] {
  const z = 1 - (2 * (i + 0.5)) / n;
  const r = Math.sqrt(1 - z * z);
  const a = i * 2.39996 + rnd() * 0.25;
  return [Math.cos(a) * r, z * 0.96 + (rnd() - 0.5) * 0.05];
}

/** Разрыв: вспышка, дым и искры по виду заряда. */
export function burst(s: Show, r: Rocket, rnd: Rng): void {
  const { x, y, color } = r;
  const base = Math.min(s.w, s.h) * 0.62 * r.power;
  s.flashes.push({ x, y, age: 0, color, power: r.power });
  for (let i = 0; i < 4; i++) s.smoke.push({ x: x + (rnd() - 0.5) * base * 0.3, y: y + (rnd() - 0.5) * base * 0.3, r: base * (0.16 + rnd() * 0.1), age: 0, color });
  if (r.text) {
    for (const [tx, ty] of r.text) {
      add(s, { x, y, vx: (rnd() - 0.5) * 14, vy: rnd() * 8, life: HOLD + SPREAD + 0.7 + rnd() * 1.1, color, size: 1.7, drag: 0.6, gravity: 70, tail: 0.05, twinkle: true, to: { fromX: x, fromY: y, x: x + tx, y: y + ty } });
    }
    return;
  }
  const second = pick(COLORS, rnd);
  switch (r.kind) {
    case 'peony':
      for (let i = 0; i < 170; i++) {
        const [dx, dy] = sphere(i, 170, rnd);
        // сердцевина другого цвета
        const core = i % 4 === 0;
        const v = base * (core ? 0.85 : 1.75) * (0.95 + rnd() * 0.1);
        add(s, { x, y, vx: dx * v, vy: dy * v, life: 1.3 + rnd() * 0.5, color: core ? second : color, drag: 2.1 });
      }
      break;
    case 'chrysanthemum':
      for (let i = 0; i < 160; i++) {
        const [dx, dy] = sphere(i, 160, rnd);
        const v = base * 1.9 * (0.96 + rnd() * 0.08);
        add(s, { x, y, vx: dx * v, vy: dy * v, life: 1.7 + rnd() * 0.5, color, drag: 2, tail: 0.2, twinkle: true });
      }
      break;
    case 'willow':
      for (let i = 0; i < 90; i++) {
        const [dx, dy] = sphere(i, 90, rnd);
        const v = base * 1.35 * (0.8 + rnd() * 0.25);
        add(s, { x, y, vx: dx * v, vy: dy * v - base * 0.12, life: 2.6 + rnd() * 0.9, color: GOLD, drag: 1.5, gravity: 74, tail: 0.34, twinkle: true, size: 1.2 });
      }
      break;
    case 'ring': {
      const tilt = 0.3 + rnd() * 0.4;
      const turn = rnd() * Math.PI;
      for (let i = 0; i < 56; i++) {
        const a = (i / 56) * Math.PI * 2;
        const [ex, ey] = [Math.cos(a), Math.sin(a) * tilt];
        const v = base * 1.85;
        add(s, { x, y, vx: (ex * Math.cos(turn) - ey * Math.sin(turn)) * v, vy: (ex * Math.sin(turn) + ey * Math.cos(turn)) * v, life: 1.5 + rnd() * 0.2, color, drag: 2, size: 1.8 });
      }
      for (let i = 0; i < 36; i++) {
        const [dx, dy] = sphere(i, 36, rnd);
        add(s, { x, y, vx: dx * base * 0.7, vy: dy * base * 0.7, life: 1.2 + rnd() * 0.4, color: second, drag: 2 });
      }
      break;
    }
    case 'palm':
      for (let i = 0; i < 13; i++) {
        const a = (i / 13) * Math.PI * 2 + rnd() * 0.2;
        const v = base * (1.35 + rnd() * 0.25);
        // «ствол» — плотная струя искр с чуть разной скоростью
        for (let k = 0; k < 7; k++) add(s, { x, y, vx: Math.cos(a) * v * (1 - k * 0.055), vy: Math.sin(a) * v * (1 - k * 0.055) - base * 0.2, life: 1.9 + rnd() * 0.5, color: k < 2 ? color : GOLD, drag: 1.5, gravity: 80, tail: 0.24, size: k < 2 ? 2 : 1.3 });
      }
      break;
    case 'crackle':
      for (let i = 0; i < 120; i++) {
        const [dx, dy] = sphere(i, 120, rnd);
        const v = base * 1.6 * (0.55 + rnd() * 0.5);
        add(s, { x, y, vx: dx * v, vy: dy * v, life: 1.5 + rnd() * 1.1, color: i % 3 ? '255 246 232' : color, drag: 2.4, tail: 0.03, twinkle: true, size: 1.4 });
      }
      break;
  }
}

/** Шаг физики, с. */
export function step(s: Show, dt: number, rnd: Rng): void {
  const flying: Rocket[] = [];
  for (const r of s.rockets) {
    r.vy += LIFT * dt;
    r.x += r.vx * dt;
    r.y += r.vy * dt;
    if (r.vy >= -30 || r.y <= r.top) {
      burst(s, r, rnd);
      continue;
    }
    // золотой хвост ракеты осыпается
    if (rnd() < dt * 70) add(s, { x: r.x + (rnd() - 0.5) * 2, y: r.y + 3, vx: (rnd() - 0.5) * 18, vy: 30 + rnd() * 40, life: 0.35 + rnd() * 0.35, color: GOLD, size: 1.1, tail: 0.03 });
    flying.push(r);
  }
  s.rockets = flying;

  s.sparks = s.sparks.filter((p) => {
    p.age += dt;
    if (p.age >= p.life) return false;
    if (p.to && p.age < SPREAD + HOLD) {
      const k = Math.min(1, p.age / SPREAD);
      const e = 1 - (1 - k) ** 3;
      p.x = p.to.fromX + (p.to.x - p.to.fromX) * e;
      p.y = p.to.fromY + (p.to.y - p.to.fromY) * e;
      return true;
    }
    const slow = Math.exp(-p.drag * dt);
    p.vx *= slow;
    p.vy = p.vy * slow + p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    return p.y < s.h + 20;
  });
  s.smoke = s.smoke.filter((p) => {
    p.age += dt;
    p.x += 9 * dt;
    p.y -= 4 * dt;
    p.r += 11 * dt;
    return p.age < PUFF_LIFE;
  });
  s.flashes = s.flashes.filter((f) => (f.age += dt) < FLASH_LIFE);
}

/** Яркость искры: горит ровно, под конец гаснет; мерцающая — вспыхивает и пропадает. */
export function brightness(p: Spark, rnd: Rng): number {
  const left = 1 - p.age / p.life;
  const fade = Math.min(1, left * 2.4);
  return p.twinkle && left < 0.55 ? fade * (rnd() < 0.45 ? 0.25 : 1) : fade;
}

/** Представление: когда, с, и что запускать. Залпы идут всё гуще, в середине — год, в конце — финал. */
export function program(text: Rocket['text']): { at: number; shell: Launch }[] {
  const out: { at: number; shell: Launch }[] = [
    { at: 0, shell: { kind: 'chrysanthemum', color: GOLD, power: 1.15 } },
    { at: 0.7, shell: { kind: 'peony' } },
    { at: 1.5, shell: { kind: 'ring' } },
    { at: 1.8, shell: { kind: 'palm' } },
  ];
  if (text) out.push({ at: 2.6, shell: { text, color: '255 214 120' } });
  for (const at of [5.6, 6.1, 6.9, 7.3, 8]) out.push({ at, shell: {} });
  // финал: золотые ивы и всё сразу
  for (let i = 0; i < 6; i++) out.push({ at: 9 + i * 0.22, shell: i % 2 ? {} : { kind: 'willow', power: 1.15 } });
  return out;
}
