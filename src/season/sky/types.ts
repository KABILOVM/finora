import type { SeasonPreset } from '../presets';
import type { SeasonKind } from '../season';

/**
 * Небо — то, что летит. Страница (блоки, сугробы, стряхивание) живёт в engine.ts и от режима не зависит; небо — одна из трёх
 * реализаций: «Лёгкий» (lite.ts, Web Animations), «Живой» (canvas2d.ts) и «Кино» (webgl.ts). Движок спрашивает у неба, какие частицы
 * пересекли верхний край блоков, и сообщает, что частица легла.
 */

/** Частица, которая может лечь на блок. `before` — её высота при прошлом вызове landers(). */
export interface Lander {
  id: number;
  x: number;
  y: number;
  before: number;
  size: number;
  sprite: number;
}

export interface SkyCtx {
  /** Слой во весь экран, куда небо кладёт свои элементы. */
  host: HTMLElement;
  preset: SeasonPreset;
  season: SeasonKind;
  w: number;
  h: number;
  dpr: number;
  dark: boolean;
  /** Частота кадров для «Живого» и «Кино» (у «Лёгкого» кадры считает браузер). */
  fps: 30 | 60;
}

export interface Sky {
  resize(w: number, h: number, dpr: number): void;
  theme(dark: boolean): void;
  /** Страницу прокрутили на dy px: частицы сдвигаются вместе с ней, мелкие и дальние — меньше. */
  scroll(dy: number): void;
  /** Частицы, которые могут лечь на блоки, с их высотой сейчас и при прошлом вызове. */
  landers(): readonly Lander[];
  /** Частица `id` легла — запустить её сверху заново. */
  respawn(id: number): void;
  /** Вкладку скрыли / снова показали. */
  pause(): void;
  resume(): void;
  stop(): void;
  /** «Живой» и «Кино» зовут, когда не успевают рисовать ('slow') или потеряли WebGL ('lost'). */
  onDemote?: (reason: 'slow' | 'lost') => void;
}
