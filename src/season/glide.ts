import type { GlideKind } from './presets';
import { gust, type PathPoint } from './snow/physics';

/**
 * Полёт лёгкого: листа, лепестка, семечка одуванчика. Чистые функции, как и физика снега. Лист не падает по прямой: он скользит из
 * стороны в сторону, в середине качка проваливается вниз быстрее, на краях зависает, и всё время наклонён туда, куда скользит.
 * Лепесток мельче и чаще переворачивается. Семечко висит на зонтике: почти не падает, ловит восходящий воздух и не вертится.
 */

export interface GlidePoint extends PathPoint {
  /** Поворот в плоскости экрана, рад. */
  roll: number;
  /** Наклон к зрителю вокруг двух осей, рад: частица видна то плашмя, то почти ребром. */
  pitch: number;
  yaw: number;
}

export interface GlideFrom {
  x: number;
  /** Средняя скорость падения и снос ветром, px/с. */
  vy: number;
  wind: number;
  /** Размах качания, px. */
  sway: number;
  /** Собственное вращение, рад/с. */
  spin: number;
  roll: number;
  phase: number;
}

const STYLE: Readonly<Record<GlideKind, { rate: number; bank: number; drop: number; tumble: number; gust: number }>> = {
  // rate — качаний в рад/с, bank — наклон на качке, drop — насколько падение неровное (0…1), tumble — скорость кувырка, рад/с
  leaf: { rate: 1.7, bank: 0.85, drop: 0.75, tumble: 0.9, gust: 34 },
  petal: { rate: 2.3, bank: 0.6, drop: 0.5, tumble: 2.1, gust: 26 },
  seed: { rate: 0.8, bank: 0.3, drop: 0.6, tumble: 0, gust: 20 },
};

const STEP = 1 / 32;
const EVERY = 8;
const MAX_POINTS = 260;

/** Путь от startY до endY, точка каждые 0,25 с; `t0` — начало по часам ветра, `seed` — зерно порывов. */
export function glidePath(kind: GlideKind, from: GlideFrom, startY: number, endY: number, t0: number, seed: number): GlidePoint[] {
  const s = STYLE[kind];
  // у каждой частицы свой ритм: одинаково качающиеся листья выглядят механизмом
  const rate = s.rate * (0.8 + 0.4 * fraction(from.phase * 3.7));
  const tumble = s.tumble * (0.5 + fraction(from.phase * 5.3)) * (from.phase % 2 > 1 ? 1 : -1);
  let x = from.x;
  let y = startY;
  let n = 0;
  const at = (): GlidePoint => {
    const t = n * STEP;
    const swing = Math.cos(rate * t + from.phase);
    return {
      t,
      x,
      y,
      roll: from.roll + from.spin * t + s.bank * swing,
      pitch: kind === 'seed' ? 0 : tumble * t + from.phase + 0.5 * Math.sin(rate * t * 2 + from.phase),
      yaw: kind === 'seed' ? 0 : 0.7 * swing,
    };
  };
  const out = [at()];
  while (out.length < MAX_POINTS) {
    const t = n * STEP;
    const swing = Math.cos(rate * t + from.phase);
    x += (from.wind + s.gust * gust(t0 + t, seed) + from.sway * rate * swing) * STEP;
    // среднее cos² — половина: средняя скорость падения остаётся vy
    y += from.vy * (1 + s.drop * (2 * swing * swing - 1)) * STEP;
    n++;
    if (y >= endY || n % EVERY === 0) out.push(at());
    if (y >= endY) break;
  }
  return out;
}

const fraction = (v: number): number => v - Math.floor(v);
