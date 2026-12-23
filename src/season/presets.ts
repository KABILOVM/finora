import type { SeasonKind, SnowSeason } from './season';

/**
 * Описания сезонных эффектов: только числа и названия, рисует их engine.ts (картинки частиц — sprites.ts). У зимы, весны и осени
 * одно устройство: что-то падает, ложится на верхний край блоков, стряхивается нажатием, а у некоторых блоков в углу есть
 * украшение. Лето другое: жара поверх страницы и немного пуха, который только летает, ничего не ложится и не стряхивается.
 */

/**
 * Как ложится на блок: сплошной сугроб (снег), россыпь отдельных частиц (лепестки, листья), брызги (дождь: капля разбивается о край
 * блока и исчезает) или никак (летний пух только летает).
 */
export type PileKind = 'cap' | 'scatter' | 'splash' | 'none';
/**
 * Настроение поверх страницы (чистый CSS, см. look.css): жара (солнце с лучами и марево), пелена дождя, гроза (пелена и молнии),
 * порывы метели; null — нет.
 */
export type MoodKind = 'heat' | 'mist' | 'storm' | 'blow';
/** Украшение «в некоторых местах»: иней в углу, еловая веточка с шаром, росток на краю, горсть опавших листьев; 'none' — у сезона его нет. */
export type AccentKind = 'frost' | 'fir' | 'sprout' | 'leaves' | 'none';

/** Манера полёта лёгкой частицы (physics: glide.ts). */
export type GlideKind = 'leaf' | 'petal' | 'seed';

export interface SeasonPreset {
  /** Сколько частиц на экране телефона (390×844); на большом экране больше (particleCount). */
  count: number;
  /** Радиус частицы, px (от и до). */
  size: readonly [number, number];
  /** Непрозрачность (от и до). */
  alpha: readonly [number, number];
  /** Скорость по горизонтали и вертикали, px/с (от и до). Положительная вертикаль — вниз. */
  vx: readonly [number, number];
  vy: readonly [number, number];
  /** Покачивание из стороны в сторону, px. */
  sway: number;
  /** Вращение, оборотов в секунду (в обе стороны). */
  spin: number;
  /** Кувыркание: частица поворачивается к зрителю то плашмя, то ребром (лепестки, листья). */
  flutter: boolean;
  /** Частица вытянута по направлению полёта (капля дождя), а не крутится сама по себе. */
  along: boolean;
  pile: PileKind;
  /** Настроение страницы: у лета жара, у дождя пелена, у метели порывы ветра. */
  mood: MoodKind | null;
  /** Доля частиц, которые, долетев до края блока, ложатся на него (остальные пролетают мимо). */
  stick: number;
  /** Сколько снега добавляет одна снежинка (высота столбика, px) — только для сугроба. */
  grow: number;
  accent: AccentKind;
  /** Насколько быстро падает стряхнутое, px/с²: снег тяжёлый, листья и пух планируют. */
  gravity: number;
  /**
   * Глубина у всего, кроме снега (у него она своя, в физике): сколько ещё частиц далеко (мелкие, тусклые, медленнее) и у самого экрана
   * (крупные, размытые), в долях от count. На блоки они не ложатся.
   */
  depth?: { far: number; near: number };
  /** Как летит лёгкое: лист качается и кувыркается, лепесток вертится, семечко одуванчика висит на своём зонтике. */
  glide?: GlideKind;
}

export const SEASON_PRESETS: Readonly<Record<SeasonKind, SeasonPreset>> = {
  winter: { count: 42, size: [1.3, 3.4], alpha: [0.6, 0.95], vx: [-8, 8], vy: [20, 52], sway: 16, spin: 0.04, flutter: false, along: false, pile: 'cap', mood: null, stick: 0.3, grow: 2.4, accent: 'frost', gravity: 520 },
  // Новый год: тихий крупный снег (под гирлянду), вместо инея на блоках еловые веточки
  newyear: { count: 40, size: [1.4, 3.7], alpha: [0.65, 1], vx: [-6, 6], vy: [18, 44], sway: 16, spin: 0.04, flutter: false, along: false, pile: 'cap', mood: null, stick: 0.32, grow: 2.6, accent: 'fir', gravity: 520 },
  spring: { count: 16, size: [4.5, 7.5], alpha: [0.8, 1], vx: [-22, 6], vy: [24, 46], sway: 22, spin: 0.12, flutter: true, along: false, pile: 'scatter', mood: null, stick: 0.35, grow: 0, accent: 'sprout', gravity: 170, depth: { far: 0.6, near: 0.2 }, glide: 'petal' },
  summer: { count: 8, size: [7, 10.5], alpha: [0.7, 0.95], vx: [8, 26], vy: [7, 16], sway: 14, spin: 0, flutter: false, along: false, pile: 'none', mood: 'heat', stick: 0, grow: 0, accent: 'none', gravity: 90, depth: { far: 1, near: 0 }, glide: 'seed' },
  autumn: { count: 14, size: [7, 11], alpha: [0.9, 1], vx: [8, 30], vy: [30, 58], sway: 34, spin: 0.08, flutter: true, along: false, pile: 'scatter', mood: null, stick: 0.35, grow: 0, accent: 'leaves', gravity: 210, depth: { far: 0.6, near: 0.2 }, glide: 'leaf' },
  // Погода: показывается в режиме «Авто» по сохранённому прогнозу (weatherEffect в season.ts). Ветер дует вправо: капли и снег косые.
  rain: { count: 46, size: [11, 18], alpha: [0.45, 0.8], vx: [56, 78], vy: [620, 860], sway: 0, spin: 0, flutter: false, along: true, pile: 'splash', mood: 'mist', stick: 0.5, grow: 0, accent: 'none', gravity: 400, depth: { far: 0.8, near: 0.08 } },
  downpour: { count: 64, size: [15, 25], alpha: [0.5, 0.9], vx: [150, 190], vy: [900, 1200], sway: 0, spin: 0, flutter: false, along: true, pile: 'splash', mood: 'storm', stick: 0.55, grow: 0, accent: 'none', gravity: 400, depth: { far: 0.9, near: 0.12 } },
  blizzard: { count: 70, size: [0.9, 2.3], alpha: [0.75, 1], vx: [150, 290], vy: [120, 260], sway: 22, spin: 0, flutter: false, along: true, pile: 'cap', mood: 'blow', stick: 0.55, grow: 3.4, accent: 'frost', gravity: 520 },
};

/** Наибольшая высота сугроба в середине блока, px. */
export const CAP_HEIGHT = 12;
/** То же на компьютере, где из снега можно лепить (play/play.ts): его должно хватать на комки. */
export const CAP_HEIGHT_PLAY = 20;
/** Россыпь: одна лежащая частица на столько px ширины блока и не больше стольких на блок. */
export const SCATTER_SPACING = 15;
export const SCATTER_MAX = 26;

/** Эффект — снег (зима, Новый год или метель): только у него есть режимы качества. */
export const isSnowSeason = (s: SeasonKind): s is SnowSeason => s === 'winter' || s === 'newyear' || s === 'blizzard';
