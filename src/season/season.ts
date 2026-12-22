/**
 * Сезонные эффекты: что летает поверх содержимого по времени года и погоде и как ложится на блоки (src/season/engine.ts). Здесь
 * только выбор эффекта — чистые функции без страницы и часов; этот файл лежит в основном, поэтому он маленький, а рисование
 * грузится отдельно.
 */

/** Время года. */
export type CalendarSeason = 'winter' | 'spring' | 'summer' | 'autumn';
/** Эффект: время года, «Новый год» (снег вместе с гирляндой и еловыми ветками) или погода. Погода — только в «Авто», по сохранённому прогнозу. */
export type SeasonKind = CalendarSeason | 'newyear' | 'rain' | 'downpour' | 'blizzard';
/** Снежные эффекты: у них физика снега, сугробы и режимы качества. */
export type SnowSeason = 'winter' | 'newyear' | 'blizzard';
/** Выбор человека (Настройки → Оформление): по дате и погоде, «Новый год», один сезон круглый год или выключено. */
export type SeasonPref = 'auto' | 'newyear' | CalendarSeason | 'off';

export const SEASON_PREFS: readonly SeasonPref[] = ['auto', 'newyear', 'winter', 'spring', 'summer', 'autumn', 'off'];
export const DEFAULT_SEASON_PREF: SeasonPref = 'auto';

export const isSeasonPref = (v: string | null): v is SeasonPref => v !== null && (SEASON_PREFS as readonly string[]).includes(v);

/**
 * Режим снега: «Лёгкий» — частицы двигает браузер по заранее рассчитанному пути (бережёт батарею), «Живой» — физика каждый кадр на
 * холсте, снег отзывается на палец, «Кино» — объёмный снег на WebGL. «Авто» выбирает по мощности устройства (src/season/snow/tier.ts).
 */
export type SnowTier = 'lite' | 'live' | 'cinema';
export type SnowQuality = 'auto' | SnowTier;

/** Время года по дате: календарные сезоны северного полушария (декабрь–февраль — зима). Берётся местная дата устройства. */
export function seasonOf(now: Date): CalendarSeason {
  const month = now.getMonth() + 1;
  if (month === 12 || month <= 2) return 'winter';
  if (month <= 5) return 'spring';
  if (month <= 8) return 'summer';
  return 'autumn';
}

/** Новогоднее время: с 15 декабря по 10 января включительно, по местной дате устройства. */
export function isNewYearTime(now: Date): boolean {
  // день года в виде ММДД, месяцы с нуля: 1115 — 15 декабря, 10 — 10 января
  const day = now.getMonth() * 100 + now.getDate();
  return day >= 1115 || day <= 10;
}

/**
 * Год, который встречают в эту дату (в декабре — следующий). Им помечается выбор, сделанный в праздники: прежний выбор («Зима», «Выкл»…)
 * на новогоднее время уступает «Авто», чтобы праздник увидели все, а сделанный в сам праздник действует сразу (readSeasonPref в theme.ts).
 */
export const newYearOf = (now: Date): string => String(now.getFullYear() + (now.getMonth() > 5 ? 1 : 0));

/** Что выбирает «Авто»: погода важнее даты, но слабый снег под Новый год — тот же снегопад, только праздничный. */
export function autoSeason(now: Date, weather: SeasonKind | null): SeasonKind {
  if (isNewYearTime(now) && (weather === null || weather === 'winter')) return 'newyear';
  return weather ?? seasonOf(now);
}

/**
 * Показывать ли новогоднее: гирлянду, еловые ветки и кнопку «Запустить салют». Частицам образа они не мешают, поэтому от живого фона
 * не зависят, и погода их не убирает: в дождь 25 декабря гирлянда остаётся. Сезон, выбранный явно, новогоднее выключает.
 */
export function isFestive(i: { pref: SeasonPref; fx: boolean; reduced: boolean; now: Date }): boolean {
  return i.fx && !i.reduced && (i.pref === 'newyear' || (i.pref === 'auto' && isNewYearTime(i.now)));
}

/**
 * Эффект по коду погоды WMO (так отвечает Open-Meteo, см. features/weather/conditions.ts); null — погода эффекта не даёт.
 * Дождь любой силы — дождь, ливень и гроза — ливень. Слабый снег — обычный снегопад, снег и снегопад — метель.
 */
export function weatherEffect(code: number | null): SeasonKind | null {
  if (code === null || !Number.isFinite(code)) return null;
  if (code === 65 || code === 81 || code === 82 || code === 95 || code === 96 || code === 99) return 'downpour';
  if ((code >= 51 && code <= 57) || code === 61 || code === 63 || code === 66 || code === 67 || code === 80) return 'rain';
  if (code === 71 || code === 77) return 'winter';
  if (code === 73 || code === 75 || code === 85 || code === 86) return 'blizzard';
  return null;
}

/** Живые фоны образов без своих частиц: нет фона или он целиком нарисован в CSS (src/styles/look.css). */
const NO_PARTICLES: readonly string[] = ['none', 'aurora', 'grid', 'lights'];
/** Частицы образа того же рода, что у эффекта: их эффект заменяет (снег образа зимой ложится на блоки, как сезонный). */
const SAME_KIND: Readonly<Record<SeasonKind, string | null>> = {
  winter: 'snow',
  newyear: 'snow',
  spring: 'petals',
  summer: null,
  autumn: 'leaves',
  rain: 'rain',
  downpour: 'rain',
  blizzard: 'snow',
};

/**
 * Какой эффект показать сейчас; null — никакого. Эффектов нет, если человек выключил «Живой фон и эффекты», у устройства включено
 * «уменьшить движение» или выбрано «Выкл». «Авто» берёт погоду (`weather`, если она даёт эффект), иначе сезон по дате, но не трогает
 * образ со своими частицами другого рода (звёзды, сердца, искры): их человек выбрал сам; только Новый год идёт при любом образе. Сезон, выбранный явно, показывается всегда
 * и погодой не перебивается.
 */
export function activeSeason(i: { pref: SeasonPref; fx: boolean; reduced: boolean; scene: string; now: Date; weather: SeasonKind | null }): SeasonKind | null {
  if (!i.fx || i.reduced || i.pref === 'off') return null;
  if (i.pref !== 'auto') return i.pref;
  const want = autoSeason(i.now, i.weather);
  return want === 'newyear' || NO_PARTICLES.includes(i.scene) || i.scene === SAME_KIND[want] ? want : null;
}
