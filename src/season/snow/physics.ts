import { SEASON_PRESETS } from '../presets';
import type { SnowSeason } from '../season';

/**
 * Физика снега — одна модель для всех режимов: «Лёгкий» запекает её в ключевые кадры (bakePath), «Живой» и «Кино» считают каждый кадр
 * (step). Чистые функции, без страницы и часов: время и случайность передаются снаружи.
 *
 * Модель: у хлопья есть предельная скорость падения (растёт с размером, но слабо — как у настоящего снега), скорость тянется к скорости
 * воздуха плюс падению с постоянной времени tau (сопротивление воздуха). Воздух = общий ветер с порывами (одинаковый на весь экран) +
 * местные вихри (ротор шума: поле без источников и стоков — соседние хлопья кружат по-разному, но согласованно). Порхание — небольшое
 * колебание по горизонтали, своё у каждого хлопья.
 */

export type Rng = () => number;

/** Быстрый генератор случайных чисел с зерном (mulberry32): одинаковое зерно — одинаковая последовательность. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Случайное значение в узле решётки, [-1, 1]. */
function lattice(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

/** Плавный переход с непрерывной второй производной: у ротора шума тогда нет «швов» на линиях решётки. */
const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Гладкий шум (value noise) в [-1, 1]. */
export function noise3(x: number, y: number, t: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const ti = Math.floor(t);
  const u = fade(x - xi);
  const v = fade(y - yi);
  const w = fade(t - ti);
  const c = (dx: number, dy: number, dt: number) => lattice(xi + dx, yi + dy, ti + dt);
  return lerp(
    lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v),
    lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}

/** Как быстро меняются вихри со временем (в долях клетки шума за секунду). */
const SWIRL_RATE = 0.15;
const CURL_EPS = 1e-3;

/** Местные вихри: ротор шума в точке (x, y) px, `scale` — размер вихря, px. Поле без дивергенции, модуль порядка 1. */
export function curl(x: number, y: number, t: number, scale: number): [number, number] {
  const nx = x / scale;
  const ny = y / scale;
  const nt = t * SWIRL_RATE;
  const dy = (noise3(nx, ny + CURL_EPS, nt) - noise3(nx, ny - CURL_EPS, nt)) / (2 * CURL_EPS);
  const dx = (noise3(nx + CURL_EPS, ny, nt) - noise3(nx - CURL_EPS, ny, nt)) / (2 * CURL_EPS);
  return [dy * 0.6, -dx * 0.6];
}

/**
 * Общий порыв ветра: три гармоники. Частоты 0.07, 0.13 и 0.31 Гц кратны 0,01 Гц — порыв повторяется ровно через GUST_PERIOD (100 с):
 * между собой гармоники не кратны, поэтому на глаз повтор не заметен, а анимацию сноса («Лёгкий») можно крутить по кругу без скачка.
 */
export const GUST_PERIOD = 100;
const GUSTS = [
  { a: 0.55, f: 0.07, p: 1, q: 0 },
  { a: 0.3, f: 0.13, p: 1.7, q: 1.3 },
  { a: 0.15, f: 0.31, p: 2.9, q: 2.1 },
] as const;

/** Общий порыв в [-1, 1] (доля от gustPx). */
export function gust(t: number, seed: number): number {
  const base = seed * 2.399963;
  let sum = 0;
  for (const g of GUSTS) sum += g.a * Math.sin(2 * Math.PI * g.f * t + base * g.p + g.q);
  return sum;
}

/** Снос порывом к моменту t (интеграл gust по времени), в долях gustPx·с: сдвиг всего плана снежинок в «Лёгком». Среднее — ноль. */
export function gustDrift(t: number, seed: number): number {
  const base = seed * 2.399963;
  let sum = 0;
  for (const g of GUSTS) {
    const w = 2 * Math.PI * g.f;
    sum -= (g.a / w) * Math.cos(w * t + base * g.p + g.q);
  }
  return sum;
}

export interface SnowEnv {
  /** Предельная скорость падения, px/с: от самого мелкого до самого крупного хлопья. */
  vy: readonly [number, number];
  /** Средний снос ветром, px/с (вправо — плюс). */
  wind: number;
  /** Амплитуда порыва, px/с. */
  gustPx: number;
  /** Сила местных вихрей, px/с. */
  turbulence: number;
  /** Порхание, px. */
  flutter: number;
  /** Высота экрана, px. */
  h: number;
  seed: number;
}

/** Размер вихря, px. */
const SWIRL_SCALE = 120;

/** Условия для снега сезона: скорости из пресета, ветер — свой у обычного снега и у метели. */
export function envFor(season: SnowSeason, h: number, seed: number): SnowEnv {
  const p = SEASON_PRESETS[season];
  const blizzard = season === 'blizzard';
  return { vy: p.vy, wind: (p.vx[0] + p.vx[1]) / 2, gustPx: blizzard ? 130 : 26, turbulence: blizzard ? 62 : 14, flutter: blizzard ? 3 : 6, h, seed };
}

export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Размер в долях от самого мелкого (0) до самого крупного (1). */
  size01: number;
  /** Глубина: 0 — далеко, 1 — у самого экрана. */
  z: number;
  /** Постоянная времени сопротивления воздуха, с. */
  tau: number;
  phase: number;
}

export const terminalVelocity = (size01: number, vy: readonly [number, number]): number => vy[0] + (vy[1] - vy[0]) * Math.sqrt(size01);

/** Скорость воздуха в точке, px/с. Ближние хлопья ветер видимо сносит сильнее (параллакс). */
export function airAt(x: number, y: number, t: number, z: number, env: SnowEnv): [number, number] {
  const gx = env.wind + env.gustPx * gust(t, env.seed) * (0.4 + 0.6 * z);
  if (env.turbulence === 0) return [gx, 0];
  const [cx, cy] = curl(x, y, t, SWIRL_SCALE);
  return [gx + env.turbulence * cx, env.turbulence * cy];
}

/** Шаг движения хлопья на dt секунд в момент t. */
export function step(b: Body, dt: number, t: number, env: SnowEnv): void {
  const [ax, ay] = airAt(b.x, b.y, t, b.z, env);
  // мелкие порхают чаще; амплитуда скорости — flutter·ω, чтобы смещение было около flutter px
  const omega = 2.2 + 1.6 * (1 - b.size01);
  const tx = ax + Math.sin(t * omega + b.phase) * env.flutter * omega;
  const ty = ay + terminalVelocity(b.size01, env.vy);
  const k = 1 - Math.exp(-dt / b.tau);
  b.vx += (tx - b.vx) * k;
  b.vy += (ty - b.vy) * k;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
}

export interface PathPoint {
  t: number;
  x: number;
  y: number;
}

const MAX_POINTS = 240;

/**
 * Путь хлопья от startY до endY: модель интегрируется с шагом stepDt (1/32 с — ровно 8 шагов на точку), точка — каждые `every` с (последняя — там, где хлопье ушло за
 * endY). t в точках — от начала пути; t0 — момент начала по часам ветра. Не больше 240 точек: слишком медленное хлопье обрывается.
 */
export function bakePath(b: Body, env: SnowEnv, startY: number, endY: number, t0: number, stepDt = 1 / 32, every = 0.25): PathPoint[] {
  const s: Body = { ...b, y: startY, vy: b.vy || terminalVelocity(b.size01, env.vy) };
  const out: PathPoint[] = [{ t: 0, x: s.x, y: s.y }];
  const perPoint = Math.max(1, Math.round(every / stepDt));
  let n = 0;
  while (out.length < MAX_POINTS) {
    step(s, stepDt, t0 + n * stepDt, env);
    n++;
    if (s.y >= endY) {
      out.push({ t: n * stepDt, x: s.x, y: s.y });
      break;
    }
    if (n % perPoint === 0) out.push({ t: n * stepDt, x: s.x, y: s.y });
  }
  return out;
}
