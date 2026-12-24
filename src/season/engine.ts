import { accentCorner, capClear, capFill, capLand, capSparkles, capVolume, COLUMN, cornerDrop, makeCap, makeScatter, scatterLand, usableLedge, type Cap, type Scatter } from './pile';
import { CAP_HEIGHT, CAP_HEIGHT_PLAY, SCATTER_MAX, SCATTER_SPACING, SEASON_PRESETS, isSnowSeason } from './presets';
import { SNOW_TIER_EVENT } from './snowTierNow';
import type { SeasonKind, SnowQuality, SnowTier } from './season';
import { afterDemotion, afterStable, lower, readHints, readMemo, resolveTier, writeMemo, type DemoteMemo, type Resolved } from './snow/tier';
import { createDotSky } from './sky/dots';
import { createLiteSky } from './sky/lite';
import type { Lander, Sky, SkyCtx } from './sky/types';
import { createSnowPlay, type Perch, type SnowPlay } from './play/play';
import { ACCENT_SIZE, accentSprite, paintSprout, particleSprites, type Sprite } from './sprites';
import { SPLASH, splashStrip } from './water';

/**
 * Сезонные эффекты: частицы падают поверх страницы, ложатся на верхний край блоков и стряхиваются нажатием, а у некоторых блоков
 * в углу — украшение сезона (иней, росток, горсть листьев). Летом ничего не ложится: только пух летает; дождь только брызгает. Обычный код без React: запускается на двух элементах и возвращает остановку.
 *
 * Как устроено, чтобы не нагружать телефон:
 *  — полёт частиц — «небо» (src/season/sky): в «Лёгком» режиме частицы двигает сам браузер (Web Animations), нашего кода в каждом
 *    кадре нет; «Живой» и «Кино» (только снег) — холст и WebGL, они включаются, только если устройство тянет;
 *  — несколько раз в секунду (а не каждый кадр) код смотрит, где сейчас частицы, и кладёт долетевшие до блока на его край;
 *  — то, что лежит на блоках, — маленькие холсты в слое, который прокручивается вместе со страницей. При прокрутке их двигает сам
 *    браузер; перерисовываются они только когда на блок что-то легло;
 *  — блоки за экраном не измеряются (IntersectionObserver), скрытая вкладка останавливает всё.
 */

/** Что считается блоком: карточки и карточка «Всего». */
const LEDGE_SELECTOR = '.card, .skin-hero';
/** Поля холста с лежащим: по бокам, над верхним краем блока и под ним (снег чуть свисает и огибает скруглённые углы), px. */
const PAD = 8;
/** Запас холста над самым высоким сугробом, px. */
const HEADROOM = 6;
const SINK = 16;
/** Как часто код смотрит на частицы и блоки, мс (не каждый кадр: падение рисует браузер). */
const TICK_MS = 110;
const MAX_LEDGES = 48;
const MAX_DEBRIS = 120;
/** Сколько всплесков дождя видно сразу: картинки заводятся один раз и переиспользуются. */
const MAX_SPLASHES = 26;
/** Перерисовка лежащего на одном блоке — не чаще, мс. */
const PILE_REDRAW_MS = 450;
/** Сколько снег должен пробыть на виду без тормозов, чтобы серия понижений «Авто» прервалась, мс. */
const STABLE_MS = 60_000;

interface Ledge {
  el: Element;
  /** Номер блока по порядку на странице: по нему выбирается, у кого есть украшение. */
  index: number;
  /** Рядом с экраном (IntersectionObserver). */
  near: boolean;
  /** Обрезан по ширине прокручиваемой лентой: лежащее вылезло бы за её край. */
  clipped: boolean;
  /** Положение на странице (в координатах документа) при последнем измерении: при прокрутке оно не меняется. */
  docLeft: number;
  docTop: number;
  width: number;
  height: number;
  /** Положение на экране: считается из положения на странице и прокрутки, без обращения к странице. */
  left: number;
  top: number;
  /** Верхний край на экране: на блок может лечь частица. */
  usable: boolean;
  radius: number;
  cap: Cap | null;
  scatter: Scatter | null;
  /** Ширина, под которую построено лежащее (блок изменил ширину — строим заново). */
  builtWidth: number;
  /** Неровность нижнего края сугроба: у каждого блока своя. */
  seed: number;
  corner: 'left' | 'right' | null;
  pile: HTMLCanvasElement | null;
  accent: HTMLCanvasElement | null;
  accentKey: string;
  dirty: boolean;
  drawnAt: number;
  /** Когда на блок «само» легло ещё немного снега (см. ambient). */
  fedAt: number;
  /** Последние выставленные сдвиги холстов, чтобы не трогать стили без нужды. */
  px: number;
  py: number;
  ax: number;
  ay: number;
}

const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/** Тёмный ли сейчас фон страницы: по яркости цвета --bg (у образов свои палитры, одного атрибута темы мало). */
export function isDark(): boolean {
  const parts = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().split(/\s+/).map(Number);
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) return 0.2126 * parts[0]! + 0.7152 * parts[1]! + 0.0722 * parts[2]! < 128;
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

/**
 * Запускает сезон `season`: `sky` — слой во весь экран для падающих частиц, `ground` — пустой слой в координатах страницы для
 * лежащего на блоках. Возвращает функцию остановки, которая убирает за собой всё созданное.
 */
export function startSeason(sky: HTMLElement, ground: HTMLElement, season: SeasonKind, quality: SnowQuality = 'auto'): () => void {
  // без Web Animations (очень старый браузер, тестовая среда) эффекта нет: это украшение, а не функция
  if (typeof sky.animate !== 'function') return () => undefined;
  const preset = SEASON_PRESETS[season];
  /** Ничего не ложится на блоки (лето): блоки не отслеживаются, слоёв с лежащим нет, нажатие ничего не стряхивает. */
  const ledgeless = preset.pile === 'none';
  /** На блоке что-то лежит (сугроб, россыпь), а не только брызгает. */
  const holdsPile = preset.pile === 'cap' || preset.pile === 'scatter';

  /** Компьютер с мышью и снег: сугробы выше, и из них можно лепить (play/play.ts). */
  const playable = preset.pile === 'cap' && (window.matchMedia?.('(min-width: 768px) and (hover: hover) and (pointer: fine)').matches ?? false);
  const capHeight = playable ? CAP_HEIGHT_PLAY : CAP_HEIGHT;
  /** Насколько холст лежащего выше блока: с запасом под горку от рассыпанного комка. */
  const rise = playable ? Math.ceil(capHeight * 1.6) + HEADROOM : capHeight + HEADROOM;
  let play: SnowPlay | null = null;
  /** Там же в режиме «Авто» снег «спокойный»: точки вместо хлопьев и никаких тяжёлых режимов (sky/dots.ts). */
  const calm = playable && quality === 'auto';

  let w = window.innerWidth;
  let h = window.innerHeight;
  let dpr = 1;
  let dark = isDark();
  let sprites: Sprite[] = [];
  let weights = 0;
  const accents = new Map<number, HTMLCanvasElement | null>();
  /** Полёт частиц (src/season/sky); заводится при первом resize, когда известны размеры экрана. */
  let flight: Sky | null = null;
  let debris = 0;
  /** Всплески дождя: окошко с лентой кадров; `until` — до какого момента занято. */
  const splashes: { el: HTMLElement; strip: HTMLCanvasElement; until: number }[] = [];
  const ledges = new Map<Element, Ledge>();
  /** Блоки, чей верхний край сейчас на экране: на них ложатся частицы. */
  const live: Ledge[] = [];
  /** Прокрутка страницы и начало слоя с лежащим (в координатах документа), как при последнем измерении или событии прокрутки. */
  let scrollX = 0;
  let scrollY = 0;
  let originX = 0;
  let originY = 0;
  /** Пора заново измерить блоки (что-то появилось, изменило размер, окно изменилось). */
  let needSurvey = true;
  /** Страницу прокрутили с прошлой проверки частиц. */
  let scrolled = false;

  const snap = (v: number): number => Math.round(v * dpr) / dpr;

  /** Шум 32×32 для зернистости сугроба: рисуется один раз (до смены темы или плотности точек). */
  let grain: { key: string; pattern: CanvasPattern | null } | null = null;
  const grainPattern = (g: CanvasRenderingContext2D): CanvasPattern | null => {
    const key = `${dark}|${dpr}`;
    if (grain?.key === key) return grain.pattern;
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 32;
    const ctx = c.getContext('2d');
    let pattern: CanvasPattern | null = null;
    if (ctx) {
      const img = ctx.createImageData(32, 32);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() < 0.5 ? 255 : dark ? 120 : 150;
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = 255;
        img.data[i + 3] = Math.random() < 0.35 ? 255 : 0;
      }
      ctx.putImageData(img, 0, 0);
      pattern = g.createPattern(c, 'repeat');
    }
    grain = { key, pattern };
    return pattern;
  };

  const pickSprite = (): number => {
    let t = Math.random() * weights;
    for (let i = 0; i < sprites.length; i++) {
      t -= sprites[i]!.weight;
      if (t <= 0) return i;
    }
    return 0;
  };

  /**
   * Положение и поворот частицы одной строкой transform (для стряхнутого: одна анимация на элемент — её браузер целиком ведёт в
   * потоке отрисовки).
   */
  const pose = (x: number, y: number, half: number, angle: number, flip: number): string =>
    `translate3d(${(x - half).toFixed(1)}px, ${(y - half).toFixed(1)}px, 0) rotate(${angle.toFixed(2)}rad) scaleY(${flip.toFixed(2)})`;

  const rebuildSprites = () => {
    sprites = particleSprites(season, dark, dpr);
    weights = sprites.reduce((sum, s) => sum + s.weight, 0);
    accents.clear();
    for (const p of splashes) p.el.remove();
    splashes.length = 0;
    flight?.theme(dark);
    for (const l of ledges.values()) {
      l.dirty = true;
      l.drawnAt = 0;
      l.accentKey = '';
    }
    play?.sync(true);
  };

  const resize = () => {
    // телефон прячет адресную строку при прокрутке — высота окна чуть меняется. Из-за этого частицы заново не запускаем
    const minor = flight !== null && window.innerWidth === w && Math.abs(window.innerHeight - h) <= 120;
    needSurvey = true;
    if (minor) {
      // холст «Живого» и «Кино» растянут на весь экран: подгоняем его высоту, иначе снег растянется и ляжет мимо блоков
      if (current !== 'lite') flight?.resize(w, window.innerHeight, dpr);
      return;
    }
    w = window.innerWidth;
    h = window.innerHeight;
    // выше двух точек на пиксель рисовать незачем: частицы мелкие и движутся
    const next = Math.min(window.devicePixelRatio || 1, 2);
    if (next !== dpr || flight === null) {
      dpr = next;
      rebuildSprites();
    }
    if (flight) flight.resize(w, h, dpr);
    else flight = calm ? createDotSky(skyCtx()) : createLiteSky(skyCtx());
    needSurvey = true;
    follow(300);
  };

  /* ───────────── Режим снега ───────────── */

  /**
   * У снега три режима (src/season/snow/tier.ts): сразу идёт «Лёгкий», а «Живой» и «Кино» грузятся отдельными файлами и подменяют его,
   * когда загрузятся. Если они не успевают рисовать («Авто») или потеряли WebGL — режим понижается на ходу.
   */
  const snow = isSnowSeason(season);
  let alive = true;
  /** Номер последней смены неба: загрузка, которую обогнала новая смена или остановка, ничего не создаёт. */
  let swap = 0;
  let resolved: Resolved | null = null;
  /*
   * Сеанс «Авто» для памяти о понижениях (snow/tier.ts): память на его начало, было ли понижение и сколько снег был на виду. Итог —
   * при остановке или уходе со страницы: минута на виду без тормозов прерывает серию, а понижение в любой момент сеанса — нет.
   */
  let memoBase: DemoteMemo | null = null;
  let sessionDemoted = false;
  let shownMs = 0;
  let shownAt: number | null = null;
  let settled = false;
  const showing = (on: boolean) => {
    const now = performance.now();
    if (!on && shownAt !== null) {
      shownMs += now - shownAt;
      shownAt = null;
    } else if (on && shownAt === null && resolved?.auto) shownAt = now;
  };
  const finishSession = () => {
    if (settled || !resolved?.auto) return;
    settled = true;
    showing(false);
    if (!sessionDemoted && shownMs >= STABLE_MS) writeMemo(afterStable(readMemo(), resolved.tier));
  };
  const skyCtx = (): SkyCtx => ({ host: sky, preset, season, w, h, dpr, dark, fps: resolved?.fps ?? 60 });

  /** Какое небо сейчас идёт. */
  let current: SnowTier = 'lite';
  const markTier = (tier: SnowTier | null) => {
    if (tier) current = tier;
    const root = document.documentElement;
    if (tier) root.setAttribute('data-snow-tier', tier);
    else root.removeAttribute('data-snow-tier');
    window.dispatchEvent(new Event(SNOW_TIER_EVENT));
  };

  const replaceSky = (next: Sky) => {
    flight?.stop();
    flight = next;
    if (document.hidden) next.pause();
  };

  const onDemote = (tier: SnowTier, reason: 'slow' | 'lost') => {
    if (!alive) return;
    if (reason === 'lost') {
      void switchTo(tier === 'cinema' ? 'live' : 'lite');
      return;
    }
    // ручной выбор человек сделал сам: не трогаем
    if (!resolved?.auto) return;
    sessionDemoted = true;
    writeMemo(afterDemotion(memoBase, resolved.tier, lower(tier), Date.now()));
    void switchTo(lower(tier));
  };

  async function switchTo(tier: SnowTier): Promise<void> {
    const mine = ++swap;
    if (tier === 'lite') {
      if (flight && current !== 'lite') replaceSky(createLiteSky(skyCtx()));
      markTier('lite');
      return;
    }
    const next = tier === 'live' ? (await import('./sky/canvas2d')).createLiveSky : (await import('./sky/webgl')).createCinemaSky;
    if (!alive || mine !== swap) return;
    const made = next(skyCtx());
    made.onDemote = (reason) => onDemote(tier, reason);
    replaceSky(made);
    markTier(tier);
  }

  const chooseTier = async () => {
    markTier('lite');
    const hints = await readHints();
    if (!alive) return;
    memoBase = readMemo();
    resolved = resolveTier(quality, hints, memoBase, Date.now());
    showing(!document.hidden);
    if (resolved.tier !== 'lite') await switchTo(resolved.tier);
  };

  /* ───────────── Блоки ───────────── */

  const io =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(
          (entries) => {
            for (const e of entries) {
              const l = ledges.get(e.target);
              if (!l) continue;
              l.near = e.isIntersecting;
              l.clipped = e.isIntersecting && e.intersectionRect.width < e.boundingClientRect.width - 2;
            }
            needSurvey = true;
          },
          // с запасом по высоте: сугроб готов раньше, чем блок въедет на экран при прокрутке
          { rootMargin: '240px 0px', threshold: [0, 0.5, 0.98] },
        )
      : null;

  /** Блок или вся страница изменили размер — положения могли сдвинуться. */
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => (needSurvey = true)) : null;

  const removeCanvases = (l: Ledge) => {
    l.pile?.remove();
    l.accent?.remove();
    l.pile = null;
    l.accent = null;
    l.accentKey = '';
  };

  const drop = (l: Ledge) => {
    io?.unobserve(l.el);
    ro?.unobserve(l.el);
    removeCanvases(l);
    ledges.delete(l.el);
  };

  /** Заново находит блоки на странице: новые начинает отслеживать, исчезнувшие забывает. */
  const collect = () => {
    if (ledgeless) return;
    const root = document.getElementById('main') ?? document.body;
    const seen = new Set<Element>();
    let index = 0;
    for (const el of root.querySelectorAll(LEDGE_SELECTOR)) {
      if (index >= MAX_LEDGES) break;
      if (el.parentElement?.closest(LEDGE_SELECTOR)) continue; // блок внутри блока — не отдельный
      seen.add(el);
      let l = ledges.get(el);
      if (!l) {
        l = { el, index, near: io === null, clipped: false, docLeft: 0, docTop: 0, left: 0, top: 0, width: 0, height: 0, usable: false, radius: 0, cap: null, scatter: null, builtWidth: 0, seed: Math.random() * 10, corner: null, pile: null, accent: null, accentKey: '', dirty: true, drawnAt: 0, fedAt: 0, px: NaN, py: NaN, ax: NaN, ay: NaN };
        ledges.set(el, l);
        io?.observe(el);
        ro?.observe(el);
        needSurvey = true;
        follow(700); // новые блоки обычно «всплывают» с новой страницей: пока едут, ставим лежащее на место каждый кадр
      }
      l.index = index++;
      // на карточке «Всего» под Новый год уже висят гирлянда и ветки (HeroGarland.tsx)
      l.corner = el.querySelector('.hero-garland') ? null : accentCorner(l.index);
    }
    for (const [el, l] of ledges) if (!seen.has(el)) drop(l);
  };

  /** Сколько лежит на блоке, доля от полного (0…1). */
  const share = (l: Ledge): number => {
    if (l.cap) {
      let full = 0;
      for (let i = 0; i < l.cap.limit.length; i++) full += l.cap.limit[i]!;
      return full > 0 ? Math.min(1, capVolume(l.cap) / (full * COLUMN)) : 0;
    }
    if (l.scatter) return l.scatter.max > 0 ? l.scatter.items.length / l.scatter.max : 0;
    return 0;
  };

  const restItem = (x: number, sprite: number, size: number) => ({ x, sprite, angle: rand(-0.55, 0.55) + (Math.random() < 0.5 ? Math.PI : 0), scale: size });

  /** Строит лежащее под нынешнюю ширину блока. Новому блоку сразу достаётся немного: снег лежит уже при открытии страницы. */
  const buildPile = (l: Ledge) => {
    const first = l.builtWidth === 0;
    const filled = first ? rand(0.4, 0.85) : share(l);
    const style = getComputedStyle(l.el);
    l.radius = Math.max(0, Math.min(parseFloat(style.borderTopLeftRadius) || 0, l.width / 2, l.height / 2, 40));
    l.builtWidth = l.width;
    if (preset.pile === 'cap') {
      l.cap = makeCap(l.width, capHeight, l.radius);
      capFill(l.cap, filled, Math.random);
    } else {
      l.scatter = makeScatter(l.width - l.radius, SCATTER_SPACING, SCATTER_MAX);
      const n = Math.round(l.scatter.max * filled * (first ? 0.8 : 1));
      for (let i = 0; i < n; i++) scatterLand(l.scatter, restItem(rand(l.radius * 0.6, l.width - l.radius * 0.6), pickSprite(), rand(preset.size[0], preset.size[1])));
    }
    if (l.pile) {
      l.pile.remove();
      l.pile = null;
    }
    l.dirty = true;
    l.drawnAt = 0;
  };

  const pileCss = (l: Ledge): [number, number] => [Math.ceil(l.width) + PAD * 2, rise + SINK];

  const makeCanvas = (className: string, cssW: number, cssH: number): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.className = className;
    c.width = Math.max(1, Math.round(cssW * dpr));
    c.height = Math.max(1, Math.round(cssH * dpr));
    c.style.width = `${cssW}px`;
    c.style.height = `${cssH}px`;
    ground.appendChild(c);
    return c;
  };

  /** Линия, на которой лежит снег в точке `x` от левого края блока: у скруглённых углов она ниже верхнего края. */
  const baseAt = (l: Ledge, x: number): number => rise + Math.min(SINK - 3, cornerDrop(Math.min(x, l.width - x), l.radius));

  /** Несколько тонких сосулек там, где козырёк снега тяжелее: места и длина зависят только от блока и при перерисовке не прыгают. */
  const drawIcicles = (g: CanvasRenderingContext2D, l: Ledge, cap: Cap, lip: (i: number) => number) => {
    for (const sp of capSparkles(cap, l.seed + 3.7)) {
      const i = Math.min(cap.h.length - 1, Math.floor(sp.x / COLUMN));
      // сосулька — примерно у каждой третьей точки и только под толстым снегом
      if (sp.depth > 0.36 || cap.h[i]! < 5) continue;
      const x = PAD + sp.x;
      const top = baseAt(l, sp.x) + lip(i) - 1.5;
      const len = Math.min(rise + SINK - top - 0.5, 4 + sp.depth * 20);
      const ice = g.createLinearGradient(0, top, 0, top + len);
      ice.addColorStop(0, dark ? 'rgb(214 230 255 / 0.95)' : 'rgb(176 202 242 / 0.95)');
      ice.addColorStop(1, dark ? 'rgb(190 214 255 / 0.55)' : 'rgb(132 168 226 / 0.75)');
      g.fillStyle = ice;
      g.beginPath();
      g.moveTo(x - 1.5, top);
      g.quadraticCurveTo(x - 0.5, top + len * 0.5, x, top + len);
      g.quadraticCurveTo(x + 0.7, top + len * 0.5, x + 1.5, top);
      g.fill();
      g.fillStyle = 'rgb(255 255 255 / 0.85)';
      g.fillRect(x - 0.7, top + 1, 0.5, len * 0.45);
    }
  };

  const drawCap = (g: CanvasRenderingContext2D, l: Ledge, cap: Cap) => {
    const n = cap.h.length;
    const xAt = (i: number): number => Math.min(l.width, (i + 0.5) * COLUMN);
    // козырёк: снег свисает с края блока неровно, у глубокого сугроба сильнее
    // (три волны разной длины: одна дала бы ровную «оборку»)
    const wave = (i: number): number => 0.5 * Math.sin(i * 0.19 + l.seed) + 0.3 * Math.sin(i * 0.47 + l.seed * 2.3) + 0.2 * Math.sin(i * 1.05 + l.seed * 4.1);
    const lip = (i: number): number => Math.min(5, cap.h[i]! * 0.5) * (0.5 + 0.5 * wave(i));
    // сосульки — под козырьком: снег рисуется поверх их корней
    if (!playable) drawIcicles(g, l, cap, lip);
    g.beginPath();
    let any = false;
    // сугроб — один или несколько кусков: там, где снега нет (у скруглённых углов, после стряхивания), контур не ведём
    for (let from = 0; from < n; from++) {
      if (cap.h[from]! < 0.3) continue;
      let to = from;
      while (to + 1 < n && cap.h[to + 1]! >= 0.3) to++;
      any = true;
      // верхний контур слева направо
      const startX = PAD + Math.max(0, xAt(from) - COLUMN / 2);
      const startY = baseAt(l, xAt(from));
      let px = startX;
      let py = startY;
      g.moveTo(px, py);
      for (let i = from; i <= to; i++) {
        const nx = PAD + xAt(i);
        const ny = baseAt(l, xAt(i)) - cap.h[i]!;
        g.quadraticCurveTo(px, py, (px + nx) / 2, (py + ny) / 2);
        px = nx;
        py = ny;
      }
      const endX = PAD + Math.min(l.width, xAt(to) + COLUMN / 2);
      const endY = baseAt(l, xAt(to));
      g.quadraticCurveTo(px, py, endX, endY);
      // нижний край справа налево: снег чуть свисает с края блока, неровно
      px = endX;
      py = endY;
      for (let i = to; i >= from; i--) {
        const nx = PAD + xAt(i);
        const ny = baseAt(l, xAt(i)) + lip(i);
        g.quadraticCurveTo(px, py, (px + nx) / 2, (py + ny) / 2);
        px = nx;
        py = ny;
      }
      g.quadraticCurveTo(px, py, startX, startY);
      g.closePath();
      from = to;
    }
    if (!any) return;
    // на компьютере снег ровный, одним цветом: без теней, зерна и искр — он перерисовывается на каждое движение комка
    if (playable) {
      g.fillStyle = dark ? 'rgb(233 236 242)' : 'rgb(250 252 255)';
      g.fill();
      if (!dark) {
        g.strokeStyle = 'rgb(150 176 220 / 0.7)';
        g.lineWidth = 1;
        g.stroke();
      }
      return;
    }
    // мягкая голубая тень на карточке под сугробом (снег отбрасывает рассеянную тень), потом чёткая — отделяет снег от светлого фона
    g.fillStyle = dark ? 'rgb(10 14 24)' : 'rgb(236 242 252)';
    g.shadowColor = dark ? 'rgb(0 0 0 / 0.45)' : 'rgb(70 110 180 / 0.3)';
    g.shadowBlur = 8;
    g.shadowOffsetY = 3;
    g.fill();
    // снег освещён сверху: верхушка белая, к низу — голубая тень
    const fill = g.createLinearGradient(0, rise - capHeight, 0, rise + SINK);
    fill.addColorStop(0, dark ? 'rgb(252 253 255)' : 'rgb(255 255 255)');
    fill.addColorStop(0.55, dark ? 'rgb(232 240 255)' : 'rgb(238 245 255)');
    fill.addColorStop(1, dark ? 'rgb(178 200 240)' : 'rgb(190 210 242)');
    g.fillStyle = fill;
    g.shadowColor = dark ? 'rgb(0 0 0 / 0.4)' : 'rgb(56 92 150 / 0.45)';
    g.shadowBlur = 3;
    g.shadowOffsetY = 1;
    g.fill();
    g.shadowColor = 'transparent';
    g.shadowBlur = 0;
    g.shadowOffsetY = 0;
    // зернистость: снег не пластик
    const grain = grainPattern(g);
    if (grain) {
      g.save();
      g.clip();
      g.globalAlpha = dark ? 0.1 : 0.07;
      g.fillStyle = grain;
      g.fillRect(0, 0, PAD * 2 + l.width, rise + SINK);
      g.restore();
    }
    if (!dark) {
      g.strokeStyle = 'rgb(120 156 210 / 0.45)';
      g.lineWidth = 0.8;
      g.stroke();
    }
    // искорки: крошечные четырёхлучевые звёздочки на тех же местах при каждой перерисовке
    g.strokeStyle = dark ? 'rgb(255 255 255 / 0.95)' : 'rgb(255 255 255 / 0.98)';
    g.lineWidth = 0.7;
    g.lineCap = 'round';
    g.beginPath();
    for (const sp of capSparkles(cap, l.seed)) {
      const i = Math.min(cap.h.length - 1, Math.floor(sp.x / COLUMN));
      const x = PAD + sp.x;
      const y = baseAt(l, sp.x) - cap.h[i]! * (1 - sp.depth);
      g.moveTo(x - 1.6, y);
      g.lineTo(x + 1.6, y);
      g.moveTo(x, y - 1.6);
      g.lineTo(x, y + 1.6);
    }
    g.stroke();
  };

  const drawScatter = (g: CanvasRenderingContext2D, l: Ledge, scatter: Scatter) => {
    for (const item of scatter.items) {
      const s = sprites[item.sprite];
      if (!s) continue;
      const base = baseAt(l, item.x);
      const x = PAD + item.x;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.globalAlpha = 1;
      g.fillStyle = dark ? 'rgb(0 0 0 / 0.28)' : 'rgb(40 50 80 / 0.14)';
      g.beginPath();
      g.ellipse(x, base + 0.8, item.scale * 0.85, 1.5, 0, 0, Math.PI * 2);
      g.fill();
      // лежит плашмя: сплющена по вертикали
      const k = item.scale / s.r;
      const cos = Math.cos(item.angle) * k * dpr;
      const sin = Math.sin(item.angle) * k * dpr;
      g.setTransform(cos, sin * 0.55, -sin, cos * 0.55, x * dpr, (base - item.scale * 0.3) * dpr);
      g.globalAlpha = 0.97;
      g.drawImage(s.img, -s.half, -s.half, s.half * 2, s.half * 2);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalAlpha = 1;
  };

  const drawPile = (l: Ledge, now: number) => {
    const g = l.pile?.getContext('2d');
    l.dirty = false;
    l.drawnAt = now;
    if (!g) return;
    const [cssW, cssH] = pileCss(l);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cssW, cssH);
    if (preset.accent === 'sprout' && l.corner !== null && l.width >= 180) {
      const at = l.corner === 'left' ? 0.2 : 0.8;
      paintSprout(g, PAD + l.width * at, rise + 0.5, 13, dark);
      paintSprout(g, PAD + l.width * at + (l.corner === 'left' ? 11 : -11), rise + 0.5, 8.5, dark);
    }
    if (l.cap) drawCap(g, l, l.cap);
    else if (l.scatter) drawScatter(g, l, l.scatter);
  };

  /** Ставит холсты блока на место (в координатах слоя) и заводит их, если ещё нет. */
  const place = (l: Ledge) => {
    if (!l.pile) {
      const [cssW, cssH] = pileCss(l);
      l.pile = makeCanvas('season-pile', cssW, cssH);
      l.px = NaN;
      l.dirty = true;
      l.drawnAt = 0;
    }
    const x = snap(l.docLeft - originX - PAD);
    const y = snap(l.docTop - originY - rise);
    if (x !== l.px || y !== l.py) {
      l.pile.style.transform = `translate(${x}px, ${y}px)`;
      l.px = x;
      l.py = y;
    }

    if (l.corner === null || preset.accent === 'sprout' || preset.accent === 'none' || l.width < 180 || l.height < 44) {
      if (l.accent) {
        l.accent.remove();
        l.accent = null;
        l.accentKey = '';
      }
      return;
    }
    const aw = Math.round(Math.min(ACCENT_SIZE, l.width * 0.5));
    const ah = Math.round(Math.min(ACCENT_SIZE, l.height));
    const radius = Math.round(l.radius);
    const key = `${l.corner}|${aw}|${ah}|${radius}`;
    if (l.accentKey !== key) {
      l.accent?.remove();
      l.accent = makeCanvas('season-accent', aw, ah);
      l.accentKey = key;
      l.ax = NaN;
      if (!accents.has(radius)) accents.set(radius, accentSprite(preset.accent, radius, dark, dpr));
      const img = accents.get(radius);
      const g = l.accent.getContext('2d');
      if (img && g) {
        // картинка нарисована для левого угла; для правого — отражаем
        if (l.corner === 'right') g.setTransform(-dpr, 0, 0, dpr, aw * dpr, 0);
        else g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.drawImage(img, 0, 0, ACCENT_SIZE, ACCENT_SIZE);
      }
    }
    if (!l.accent) return;
    const ax = snap((l.corner === 'left' ? l.docLeft : l.docLeft + l.width - aw) - originX);
    const ay = snap(l.docTop - originY);
    if (ax !== l.ax || ay !== l.ay) {
      l.accent.style.transform = `translate(${ax}px, ${ay}px)`;
      l.ax = ax;
      l.ay = ay;
    }
  };

  /**
   * Без обращения к странице: по запомненным положениям блоков и прокрутке решает, какие блоки сейчас на экране, и держит их
   * холсты на месте. Вызывается несколько раз в секунду и ничего не стоит, пока ничего не меняется.
   */
  const arrange = () => {
    live.length = 0;
    for (const l of ledges.values()) {
      l.left = l.docLeft - scrollX;
      l.top = l.docTop - scrollY;
      // холсты держим у блоков рядом с экраном; у ушедших далеко — нет (снег в памяти остаётся)
      const shown = l.near && !l.clipped && l.width >= 96 && l.height >= 28;
      l.usable = shown && usableLedge(l, w, h);
      if (l.usable) live.push(l);
      if (!shown) {
        if (l.pile || l.accent) removeCanvases(l);
        continue;
      }
      // дождь только брызгает: лежащего нет, холсты не нужны
      if (!holdsPile) continue;
      if (Math.abs(l.width - l.builtWidth) > 3) buildPile(l);
      place(l);
    }
    play?.sync();
  };

  /**
   * Измеряет блоки рядом с экраном. Это чтение страницы (браузер пересчитывает стили), поэтому делается только когда что-то
   * изменилось — появились блоки, изменился размер, — и изредка для страховки, а не постоянно.
   */
  const survey = () => {
    needSurvey = false;
    lastSurvey = performance.now();
    scrollX = window.scrollX;
    scrollY = window.scrollY;
    const origin = ground.getBoundingClientRect();
    originX = origin.left + scrollX;
    originY = origin.top + scrollY;
    for (const l of ledges.values()) {
      if (!l.el.isConnected) {
        drop(l);
        continue;
      }
      if (!l.near) continue;
      const r = l.el.getBoundingClientRect();
      l.docLeft = r.left + scrollX;
      l.docTop = r.top + scrollY;
      l.width = r.width;
      l.height = r.height;
    }
    arrange();
  };

  /* ───────────── Падение, приземление, стряхивание ───────────── */

  /** Всплеск: капля разбилась о верхний край блока — по воде расходится кольцо, вверх вылетает корона брызг (лента кадров, water.ts). */
  const splash = (x: number, y: number) => {
    const now = performance.now();
    let free = splashes.find((p) => p.until <= now);
    if (!free) {
      if (splashes.length >= MAX_SPLASHES) return;
      const strip = splashStrip(dark, dpr, Math.random);
      if (!strip) return;
      const el = document.createElement('span');
      el.className = 'season-splash';
      el.appendChild(strip);
      sky.appendChild(el);
      free = { el, strip, until: 0 };
      splashes.push(free);
    }
    const duration = rand(300, 430);
    const size = rand(0.65, 1.15) * (season === 'downpour' ? 1.2 : 1);
    free.until = now + duration + 30;
    free.el.style.transform = `translate(${(x - SPLASH.w / 2).toFixed(1)}px, ${(y - SPLASH.h + 4).toFixed(1)}px) scale(${(Math.random() < 0.5 ? -size : size).toFixed(2)}, ${size.toFixed(2)})`;
    // кадры — сдвиг ленты на целое число кадров; после последнего окошко пустое
    free.strip.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-SPLASH.w * SPLASH.frames}px)` }], { duration, easing: `steps(${SPLASH.frames})`, fill: 'both' });
  };

  /** Частица долетела до блока в точке `x` от его левого края. false — не легла (места нет), летит дальше. */
  const settle = (l: Ledge, x: number, p: Lander): boolean => {
    if (preset.pile === 'splash') {
      splash(l.left + x, l.top);
      return true;
    }
    if (l.cap) {
      if (!capLand(l.cap, x, preset.grow * (0.7 + 0.6 * Math.min(1, p.size / preset.size[1])))) return false;
    } else if (l.scatter) {
      if (x < l.radius * 0.6 || x > l.width - l.radius * 0.6) return false;
      if (!scatterLand(l.scatter, restItem(x, p.sprite, p.size))) return false;
    } else return false;
    l.dirty = true;
    return true;
  };

  /**
   * Верхние блоки заслоняют нижние, и до тех долетает мало. Поэтому на каждый видимый блок изредка «само» ложится ещё немного
   * снега (мелкие снежинки, которых не видно): сугроб растёт на всех блоках, а не только на верхнем.
   */
  const ambient = (now: number) => {
    if (preset.pile !== 'cap') return;
    for (const l of live) {
      if (!l.cap || now - l.fedAt < 2200) continue;
      l.fedAt = now + rand(0, 800);
      if (capLand(l.cap, rand(0, l.width), preset.grow * 1.2)) l.dirty = true;
    }
  };

  /**
   * Стряхнутая частица: летит по дуге и гаснет. Тоже готовая анимация, которую ведёт браузер; по окончании картинка удаляется.
   * (x, y) — откуда на экране, (vx, vy) — начальная скорость, px/с.
   */
  const fling = (x: number, y: number, vx: number, vy: number, sprite: number, size: number, angle: number, alpha: number, ttl: number) => {
    const s = sprites[sprite];
    if (!s || debris >= MAX_DEBRIS) return;
    const side = (s.half * 2 * size) / s.r;
    const el = document.createElement('canvas');
    el.className = 'season-flake';
    el.width = Math.max(1, Math.round(side * dpr));
    el.height = el.width;
    el.style.width = `${side}px`;
    el.style.height = `${side}px`;
    el.getContext('2d')?.drawImage(s.img, 0, 0, el.width, el.height);
    const heavy = preset.pile === 'cap';
    const phase = Math.random() * Math.PI * 2;
    const spin = s.turn ? rand(-1, 1) * Math.PI * 3 : 0;
    const steps = 10;
    const frames: Keyframe[] = [];
    for (let i = 0; i <= steps; i++) {
      const k = i / steps;
      const t = ttl * k;
      // по горизонтали воздух тормозит; лёгкое (лепестки, листья) ещё и покачивается, а падает не быстрее предела
      const dx = vx * t * (1 - 0.4 * k) + (heavy ? 0 : Math.sin(t * 3 + phase) * 12 * k);
      const dy = heavy ? vy * t + 0.5 * preset.gravity * t * t : Math.min(vy * t + 0.5 * preset.gravity * t * t, vy * t + 150 * t);
      frames.push({ transform: pose(x + dx, y + dy, side / 2, angle + spin * k, 1), opacity: alpha * (k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1) });
    }
    sky.appendChild(el);
    debris++;
    const done = () => {
      if (!el.isConnected) return;
      el.remove();
      debris--;
    };
    const anim = el.animate(frames, { duration: ttl * 1000, easing: 'linear', fill: 'both' });
    anim.onfinish = done;
    anim.oncancel = done;
  };

  /** Стряхивает всё, что лежит на блоке: оно осыпается вниз, блок слегка вздрагивает. */
  const shake = (l: Ledge) => {
    let any = false;
    if (l.cap) {
      const cap = l.cap;
      let columns = 0;
      for (let i = 0; i < cap.h.length; i++) if (cap.h[i]! > 0.6) columns++;
      const stride = Math.max(1, Math.ceil(columns / 40));
      let k = 0;
      for (let i = 0; i < cap.h.length; i++) {
        const height = cap.h[i]!;
        if (height <= 0.6 || k++ % stride !== 0) continue;
        any = true;
        const x = (i + 0.5) * COLUMN;
        for (let j = 0; j < (height > 5 ? 2 : 1); j++) {
          fling(l.left + x + rand(-2, 2), l.top + baseAt(l, x) - rise - Math.random() * height, rand(-60, 60), rand(-120, -20), Math.random() < 0.7 ? 0 : 1, rand(1.2, 3.2), 0, rand(0.75, 1), rand(0.9, 1.5));
        }
      }
      capClear(cap);
    } else if (l.scatter && l.scatter.items.length > 0) {
      any = true;
      for (const item of l.scatter.items) {
        fling(l.left + item.x, l.top + baseAt(l, item.x) - rise - item.scale * 0.3, rand(-70, 70), rand(-150, -40), item.sprite, item.scale, item.angle, 0.95, rand(1.6, 2.4));
      }
      l.scatter.items.length = 0;
    }
    if (!any) return;
    l.dirty = true;
    l.drawnAt = 0;
    l.fedAt = performance.now() + 1500;
    if (l.pile) drawPile(l, performance.now());
    // блок вздрагивает. Свойство translate не спорит с transform, которым блок может двигаться сам (нажатие, появление)
    try {
      (l.el as HTMLElement).animate?.([{ translate: '0 0' }, { translate: '-2px 1px' }, { translate: '2px 0' }, { translate: '-1px 1px' }, { translate: '0 0' }], { duration: 300, easing: 'ease-out' });
    } catch {
      /* старый браузер не умеет — снег всё равно осыпался */
    }
  };

  /**
   * Смотрит, какие частицы с прошлой проверки пересекли верхний край блока, и кладёт их на него. `collide` — проверять ли: если
   * страницу за это время прокрутили, блоки «прыгнули», и проверка врала бы.
   */
  const land = (collide: boolean) => {
    if (!flight) return;
    for (const f of flight.landers()) {
      // y меньше прежнего — частица долетела до низа и начала путь заново
      if (!collide || f.y <= f.before) continue;
      for (const l of live) {
        const edge = l.top - 2;
        if (f.before > edge || f.y <= edge || f.x <= l.left + 2 || f.x >= l.left + l.width - 2) continue;
        if (Math.random() < preset.stick && settle(l, f.x - l.left, f)) flight.respawn(f.id);
        break;
      }
    }
  };

  /* ───────────── Ход времени ───────────── */

  let timer = 0;
  let lastCollect = -Infinity;
  let lastSurvey = -Infinity;
  let needCollect = true;

  const tick = () => {
    const now = performance.now();
    if ((needCollect && now - lastCollect > 150) || now - lastCollect > 2000) {
      needCollect = false;
      lastCollect = now;
      collect();
      // тема могла смениться вместе с системной, без события приложения
      if (isDark() !== dark) {
        dark = !dark;
        rebuildSprites();
      }
    }
    if (needSurvey || now - lastSurvey > 2500) survey();
    else arrange();
    // если страницу за это время прокрутили, блоки «прыгнули» — приземление в этот раз не проверяем
    land(!scrolled);
    scrolled = false;
    ambient(now);
    for (const l of ledges.values()) if (l.dirty && l.pile && now - l.drawnAt > PILE_REDRAW_MS) drawPile(l, now);
  };

  /* Пока блоки едут (новая страница всплывает, окно меняет размер), лежащее ставится на место каждый кадр — недолго. */
  let followUntil = 0;
  let followFrame = 0;
  const track = () => {
    followFrame = 0;
    if (performance.now() > followUntil || document.hidden) return;
    survey();
    followFrame = requestAnimationFrame(track);
  };
  function follow(ms: number): void {
    if (ledgeless) return;
    followUntil = Math.max(followUntil, performance.now() + ms);
    if (followFrame === 0) followFrame = requestAnimationFrame(track);
  }

  const start = () => {
    // без блоков смотреть не на что: ни таймера, ни измерений — пух летит сам, его ведёт браузер
    if (ledgeless || timer !== 0 || document.hidden) return;
    needSurvey = true;
    timer = window.setInterval(tick, TICK_MS);
    tick();
  };
  const stop = () => {
    window.clearInterval(timer);
    timer = 0;
  };
  const onVisibility = () => {
    showing(!document.hidden);
    if (document.hidden) {
      stop();
      flight?.pause();
      return;
    }
    flight?.resume();
    start();
  };
  const onTheme = () => {
    dark = isDark();
    rebuildSprites();
  };

  /* Нажатие (не прокрутка): палец почти не сдвинулся и быстро поднялся. При прокрутке браузер шлёт pointercancel, а не pointerup. */
  let down: { id: number; x: number; y: number; at: number } | null = null;
  const onDown = (e: PointerEvent) => {
    down = null;
    // потянули снег — это игра; просто нажали и отпустили — как обычно, стряхнуть (onUp)
    play?.down(e);
    down = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp };
  };
  const onUp = (e: PointerEvent) => {
    const d = down;
    down = null;
    if (play?.up(e)) return;
    if (!d || d.id !== e.pointerId || e.timeStamp - d.at > 700 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12) return;
    let el = e.target instanceof Element ? e.target.closest(LEDGE_SELECTOR) : null;
    while (el && !ledges.has(el)) el = el.parentElement?.closest(LEDGE_SELECTOR) ?? null;
    const l = el ? ledges.get(el) : undefined;
    if (!l) return;
    survey(); // точное положение блока в момент нажатия
    if (l.usable) shake(l);
  };
  /** Прокрутка, на которую частицы уже ответили: от неё считается, на сколько страницу прокрутили с прошлого раза. */
  let flakeScrollY = window.scrollY;
  const onScroll = () => {
    scrollX = window.scrollX;
    scrollY = window.scrollY;
    scrolled = true;
    const dy = scrollY - flakeScrollY;
    flakeScrollY = scrollY;
    // летящие частицы движутся вместе со страницей (мелкие, дальние — меньше): это делает небо
    if (dy !== 0) flight?.scroll(dy);
  };

  const mo = !ledgeless && typeof MutationObserver === 'function' ? new MutationObserver(() => (needCollect = true)) : null;
  mo?.observe(document.getElementById('main') ?? document.body, { childList: true, subtree: true });
  if (!ledgeless) ro?.observe(document.getElementById('main') ?? document.body);

  resize();
  start();
  if (snow && !calm) void chooseTier();
  if (calm) {
    markTier('lite');
    // плывущий под стеклянными карточками фон стоит дороже самого снега: пока идёт «спокойный» снег, он замирает (look.css)
    document.documentElement.setAttribute('data-snow-calm', '');
  }
  window.addEventListener('resize', resize);
  window.addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', finishSession);
  window.addEventListener('finora-theme-change', onTheme);
  // не passive: игре со снегом нужно отменить выделение текста
  document.addEventListener('pointerdown', onDown, { capture: true });
  const redraw = new Set<Ledge>();
  if (playable) {
    play = createSnowPlay({
      layer: ground,
      perches: () => {
        const out: Perch[] = [];
        // и ушедшие за экран тоже: снеговик на них никуда не девается, пока блок есть на странице
        for (const l of ledges.values()) if (l.cap && l.el.isConnected) out.push({ el: l.el, left: l.docLeft, top: l.docTop, width: l.width, cap: l.cap });
        return out;
      },
      origin: () => ({ x: originX, y: originY }),
      changed: (el) => {
        const l = ledges.get(el);
        if (!l) return;
        l.dirty = true;
        // не чаще раза в кадр, сколько бы раз ни двинулась мышь
        if (redraw.size === 0) requestAnimationFrame(() => {
          for (const q of redraw) if (q.pile) drawPile(q, performance.now());
          redraw.clear();
        });
        redraw.add(l);
      },
      puff: (x, y, count) => {
        for (let i = 0; i < count; i++) fling(x + rand(-10, 10), y + rand(-8, 8), rand(-150, 150), rand(-220, -30), Math.random() < 0.7 ? 0 : 1, rand(1.4, 3.6), 0, rand(0.75, 1), rand(0.8, 1.4));
      },
      dark: () => dark,
      dpr: () => dpr,
    });
  }
  document.addEventListener('pointerup', onUp, { capture: true, passive: true });

  return () => {
    stop();
    play?.stop();
    play = null;
    cancelAnimationFrame(followFrame);
    followUntil = 0;
    mo?.disconnect();
    io?.disconnect();
    ro?.disconnect();
    window.removeEventListener('resize', resize);
    window.removeEventListener('scroll', onScroll);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', finishSession);
    window.removeEventListener('finora-theme-change', onTheme);
    document.removeEventListener('pointerdown', onDown, { capture: true });
    document.removeEventListener('pointerup', onUp, { capture: true });
    finishSession();
    alive = false;
    swap++;
    if (snow) markTier(null);
    document.documentElement.removeAttribute('data-snow-calm');
    flight?.stop();
    flight = null;
    ledges.clear();
    live.length = 0;
    sky.replaceChildren();
    ground.replaceChildren();
  };
}
