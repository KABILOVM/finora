import { FIR_TONES, firBranch, glassBall } from './festive/fir';
import { blossom, dandelion, petal, treeLeaf, TREES } from './flora';
import { isSnowSeason, type AccentKind } from './presets';
import type { SeasonKind, SnowSeason } from './season';
import { mulberry32, type Rng } from './snow/physics';
import { streak } from './water';

/**
 * Картинки сезонных частиц и украшений. Каждая рисуется ОДИН раз в маленький холст в памяти, а потом только копируется на экран
 * (drawImage): это намного дешевле, чем каждый кадр заново строить градиенты и контуры. Цвета зависят от темы: белый снег на белой
 * карточке не виден, поэтому на светлой теме у него голубой край.
 */

export interface Sprite {
  img: HTMLCanvasElement;
  /** Половина стороны картинки, px (вместе с полями под свечение). */
  half: number;
  /** Радиус самой частицы внутри картинки, px: частица радиуса s рисуется в масштабе s / r. */
  r: number;
  /** Во сколько раз эта частица крупнее обычной (кристалл-снежинка заметнее точки). */
  boost: number;
  /** Как часто встречается среди частиц (вес). */
  weight: number;
  /** Есть ли смысл вращать: у круглой точки поворот не виден, у кристалла, лепестка и листа — виден. */
  turn: boolean;
}

type Ctx = CanvasRenderingContext2D;

function sprite(half: number, r: number, dpr: number, weight: number, boost: number, turn: boolean, paint: (ctx: Ctx) => void): Sprite | null {
  const img = document.createElement('canvas');
  const px = Math.ceil(half * 2 * dpr);
  img.width = px;
  img.height = px;
  const ctx = img.getContext('2d');
  if (!ctx) return null;
  ctx.scale(dpr, dpr);
  ctx.translate(half, half);
  paint(ctx);
  return { img, half, r, boost, weight, turn };
}

const rgb = (color: string, alpha: number): string => `rgb(${color} / ${alpha})`;

/** Мягкий шарик: яркая середина, цветной край, дальше — прозрачно. */
function softDot(ctx: Ctx, r: number, core: string, rim: string, rimAlpha: number): void {
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.5);
  g.addColorStop(0, rgb(core, 1));
  g.addColorStop(0.42, rgb(core, 0.95));
  g.addColorStop(0.68, rgb(rim, rimAlpha));
  g.addColorStop(1, rgb(rim, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.5, 0, Math.PI * 2);
  ctx.fill();
}

/** Снег в метели: мягкая точка, растянутая вдоль ветра (след от быстрого движения). Длинная ось — по +x, частицу поворачивают по полёту. */
function windDot(ctx: Ctx, r: number, core: string, rim: string, rimAlpha: number): void {
  ctx.save();
  ctx.scale(3.4, 1);
  softDot(ctx, r, core, rim, rimAlpha);
  ctx.restore();
}

/**
 * Ком снега — так выглядит большая часть настоящего снегопада: несколько слипшихся мягких долей, неровный край. `rnd` задаёт форму,
 * чтобы комья были разные.
 */
function clump(ctx: Ctx, r: number, core: string, rim: string, rimAlpha: number, rnd: Rng): void {
  const lobes = 5 + Math.floor(rnd() * 3);
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2 + rnd() * 0.8;
    const d = i === 0 ? 0 : r * (0.25 + rnd() * 0.3);
    const lr = r * (i === 0 ? 0.62 : 0.34 + rnd() * 0.2);
    ctx.save();
    ctx.translate(Math.cos(a) * d, Math.sin(a) * d);
    softDot(ctx, lr, core, rim, rimAlpha);
    ctx.restore();
  }
}

/** Снежинка-пластинка: шестиугольник, плотный край и прозрачнее середина (так у тонкой ледяной пластинки), тонкий внутренний контур. */
function plate(ctx: Ctx, r: number, color: string): void {
  const hex = (k: number) => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + Math.PI / 6;
      if (i === 0) ctx.moveTo(Math.cos(a) * r * k, Math.sin(a) * r * k);
      else ctx.lineTo(Math.cos(a) * r * k, Math.sin(a) * r * k);
    }
    ctx.closePath();
  };
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, rgb(color, 0.55));
  g.addColorStop(0.8, rgb(color, 0.8));
  g.addColorStop(1, rgb(color, 0.95));
  ctx.fillStyle = g;
  hex(1);
  ctx.fill();
  ctx.strokeStyle = rgb(color, 0.9);
  ctx.lineWidth = r * 0.08;
  hex(0.55);
  ctx.stroke();
}

/** Дендрит — ветвистый кристалл: шесть одинаковых лучей (симметрия льда), веточки на случайных местах, у каждого дендрита свои. */
function dendrite(ctx: Ctx, r: number, color: string, rnd: Rng): void {
  const branches = Array.from({ length: 2 + Math.floor(rnd() * 3) }, () => ({ at: 0.3 + rnd() * 0.55, len: 0.15 + rnd() * 0.25 }));
  ctx.strokeStyle = rgb(color, 0.95);
  ctx.lineWidth = r * 0.1;
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r);
    for (const b of branches) {
      const len = r * b.len * (1 - b.at * 0.5);
      ctx.moveTo(0, -r * b.at);
      ctx.lineTo(len * 0.85, -r * b.at - len * 0.55);
      ctx.moveTo(0, -r * b.at);
      ctx.lineTo(-len * 0.85, -r * b.at - len * 0.55);
    }
    ctx.stroke();
    ctx.restore();
  }
  softDot(ctx, r * 0.16, color, color, 0.8);
}

/** Боке: хлопье у самого экрана, не в фокусе — большой мягкий прозрачный диск с чуть более ярким краем (как у объектива). */
/**
 * Как гаснет крупный размытый хлопок от середины к краю: [доля радиуса, доля яркости]. Мягкий диск, ярче всего в середине: светлый
 * ободок превращал его в мыльный пузырь.
 */
export const BOKEH_STOPS: readonly (readonly [number, number])[] = [
  [0, 1],
  [0.4, 0.85],
  [0.75, 0.4],
  [1, 0],
];

function bokeh(ctx: Ctx, r: number, color: string, alpha: number): void {
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  for (const [at, k] of BOKEH_STOPS) g.addColorStop(at, rgb(color, alpha * k));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Картинки снега: хлопья (на блоки ложатся они), боке для ближнего плана и тусклая точка для дальнего «тумана». */
export interface SnowSprites {
  flakes: Sprite[];
  bokeh: Sprite | null;
  haze: Sprite | null;
}

export function snowSprites(season: SnowSeason, dark: boolean, dpr: number): SnowSprites {
  // на светлой теме белая снежинка на белой карточке не видна: она вся голубая, без белой середины (иначе выходит «колечко»)
  const core = dark ? '255 255 255' : '158 190 238';
  const rim = dark ? '214 230 255' : '158 190 238';
  const line = dark ? '236 244 255' : '120 160 220';
  const rimAlpha = dark ? 0.75 : 0.55;
  const list: (Sprite | null)[] = [];
  if (season === 'blizzard') {
    // метель: быстрые вытянутые по ветру штрихи среди комьев
    list.push(sprite(14, 4, dpr, 6, 1, false, (c) => windDot(c, 2.6, core, rim, dark ? 0.75 : 0.6)));
    list.push(sprite(14, 4, dpr, 3, 0.8, false, (c) => windDot(c, 2.6, dark ? core : '140 176 232', rim, dark ? 1 : 0.65)));
  }
  for (let i = 0; i < 3; i++) {
    const rnd = mulberry32(11 + i);
    list.push(sprite(9, 4, dpr, 6, 1, false, (c) => clump(c, 4, i === 2 && !dark ? '140 176 232' : core, rim, rimAlpha, rnd)));
  }
  list.push(sprite(9, 8, dpr, 2, 1.6, true, (c) => plate(c, 8, line)));
  for (let i = 0; i < 2; i++) {
    const rnd = mulberry32(31 + i);
    list.push(sprite(9, 8, dpr, 1, 2.1, true, (c) => dendrite(c, 8, line, rnd)));
  }
  return {
    flakes: list.filter((s): s is Sprite => s !== null),
    bokeh: sprite(16, 16, dpr, 1, 1, false, (c) => bokeh(c, 16, dark ? '236 244 255' : '150 184 236', dark ? 0.24 : 0.3)),
    haze: sprite(4, 2, dpr, 1, 1, false, (c) => softDot(c, 2, core, rim, rimAlpha * 0.6)),
  };
}

/** Картинки падающих частиц сезона. `dark` — тёмная тема; `dpr` — плотность точек экрана. */
export function particleSprites(season: SeasonKind, dark: boolean, dpr: number): Sprite[] {
  const list: (Sprite | null)[] = [];
  if (isSnowSeason(season)) return snowSprites(season, dark, dpr).flakes;
  if (season === 'rain' || season === 'downpour') {
    // светлая тема: капля тёмно-голубая; тёмная: светло-голубая, со светлой жилкой
    const [color, light] = dark ? ['150 184 238', '240 247 255'] : ['64 98 164', '178 204 246'];
    list.push(sprite(11, 10, dpr, 1, 1, false, (c) => streak(c, 10, color!, light!)));
  } else if (season === 'spring') {
    // абрикос: почти белые лепестки, розовые у основания; изредка целый цветок
    const tones: readonly (readonly [string, string])[] = dark
      ? [['240 128 168', '255 226 236'], ['248 160 190', '255 240 245'], ['226 104 152', '255 206 222']]
      : [['232 104 152', '255 208 224'], ['240 136 176', '255 224 234'], ['214 84 138', '252 186 208']];
    for (const [base, tip] of tones) list.push(sprite(10, 8, dpr, 4, 1, true, (c) => petal(c, 8, base, tip)));
    list.push(sprite(12, 11, dpr, 1, 1.7, true, (c) => blossom(c, 11, tones[0]![0], tones[0]![1])));
  } else if (season === 'summer') {
    const thread = dark ? '255 252 240' : '126 112 84';
    for (let i = 0; i < 2; i++) {
      const rnd = mulberry32(51 + i);
      list.push(sprite(11, 10, dpr, 1, 1, false, (c) => dandelion(c, 10, thread, dark ? '196 160 104' : '122 84 44', rnd)));
    }
  } else {
    // клёна больше всего; у каждого дерева свой силуэт, размер и цвета
    for (const [name, weight, boost] of [['maple', 3, 1.12], ['birch', 3, 0.86], ['oak', 2, 1.05], ['willow', 1, 1]] as const) {
      const tree = TREES[name];
      tree.tones.forEach((_, tone) => list.push(sprite(13, 10, dpr, weight / tree.tones.length, boost, true, (c) => treeLeaf(c, tree, 10, tone))));
    }
  }
  return list.filter((s): s is Sprite => s !== null);
}

/** Предсказуемые «случайные» числа: украшение на каждом блоке выглядит одинаково от кадра к кадру и после перерисовки. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Сторона картинки углового украшения, px. */
export const ACCENT_SIZE = 92;

/** Контур угла блока со скруглением `r`: украшение не вылезает за скруглённый угол карточки. */
function cornerClip(ctx: Ctx, r: number, size: number): void {
  ctx.beginPath();
  ctx.moveTo(0, size);
  ctx.lineTo(0, r);
  ctx.arcTo(0, 0, r, 0, r);
  ctx.lineTo(size, 0);
  ctx.lineTo(size, size);
  ctx.closePath();
  ctx.clip();
}

/** Иней: перистые кристаллы растут от краёв блока внутрь и тают к середине. */
function frost(ctx: Ctx, r: number, dark: boolean): void {
  const S = ACCENT_SIZE;
  const ice = dark ? '176 212 255' : '150 192 240';
  const line = dark ? '232 243 255' : '104 152 218';
  const haze = ctx.createRadialGradient(0, 0, 0, 0, 0, S);
  haze.addColorStop(0, rgb(ice, dark ? 0.42 : 0.5));
  haze.addColorStop(0.5, rgb(ice, dark ? 0.16 : 0.2));
  haze.addColorStop(1, rgb(ice, 0));
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, S, S);

  const rnd = seeded(20261218);
  ctx.strokeStyle = rgb(line, dark ? 0.8 : 0.72);
  ctx.lineCap = 'round';
  const feather = (x: number, y: number, angle: number, length: number): void => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(length * 0.5, length * 0.06 * (rnd() - 0.5) * 6, length, 0);
    ctx.stroke();
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let d = 4; d < length - 2; d += 3.6) {
      const barb = (1 - d / length) * (length * 0.24) + 1.4;
      for (const side of [-1, 1]) {
        ctx.moveTo(d, 0);
        ctx.lineTo(d + barb * 0.62, side * barb * 0.78);
      }
    }
    ctx.stroke();
    ctx.restore();
  };
  // от верхнего края вниз, от бокового — вбок, из самого угла — по диагонали
  for (let i = 0; i < 5; i++) feather(r * 0.6 + 6 + i * 13 + rnd() * 5, 0.5, Math.PI / 2 - 0.5 + rnd() * 0.5, 16 + rnd() * 20 - i * 2);
  for (let i = 0; i < 5; i++) feather(0.5, r * 0.6 + 6 + i * 13 + rnd() * 5, 0.5 - rnd() * 0.5, 16 + rnd() * 20 - i * 2);
  feather(r * 0.3, r * 0.3, Math.PI / 4, 44);
  feather(r * 0.3, r * 0.3, Math.PI / 4 - 0.42, 30);
  feather(r * 0.3, r * 0.3, Math.PI / 4 + 0.42, 30);

  ctx.fillStyle = rgb(dark ? '255 255 255' : line, dark ? 0.85 : 0.6);
  for (let i = 0; i < 34; i++) {
    const a = rnd() * (Math.PI / 2);
    const d = 6 + rnd() * rnd() * (S - 14);
    ctx.beginPath();
    ctx.arc(Math.cos(a) * d, Math.sin(a) * d, 0.35 + rnd() * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }

  // к середине блока иней тает
  ctx.globalCompositeOperation = 'destination-in';
  const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, S * 0.98);
  fade.addColorStop(0, 'rgb(0 0 0 / 1)');
  fade.addColorStop(0.55, 'rgb(0 0 0 / 0.75)');
  fade.addColorStop(1, 'rgb(0 0 0 / 0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, S, S);
  ctx.globalCompositeOperation = 'source-over';
}

/**
 * Опавшие листья: горсть из пяти листьев, прижатых к верхнему краю блока в углу и обрезанных его скруглённым краем, как будто они
 * лежат на карточке. Цвета те же, что у листьев в воздухе. Занимает только полоску у края (около 48×23 px): заголовок и подписи
 * карточки, которые начинаются от отступа в 16–20 px, остаются чистыми.
 */
function leaves(ctx: Ctx, dark: boolean): void {
  // (x, y, радиус, поворот, дерево, оттенок) — от дальнего к ближнему
  const pile = [
    [40, 7, 8, 1.9, 'birch', 1],
    [7, 14, 8, 2.6, 'oak', 0],
    [19, 19, 8.5, -2.2, 'birch', 0],
    [27, 8, 10, 1.2, 'maple', 0],
    [11, 5, 8.5, 0.5, 'maple', 1],
  ] as const;
  for (const [x, y, r, angle, tree, tone] of pile) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.shadowColor = dark ? 'rgb(0 0 0 / 0.5)' : 'rgb(60 36 20 / 0.34)';
    ctx.shadowBlur = 2.5;
    ctx.shadowOffsetX = 0.6;
    ctx.shadowOffsetY = 1.4;
    treeLeaf(ctx, TREES[tree], r, tone);
    ctx.restore();
  }
}

/** Еловая веточка с шаром, прижатая к верхнему углу карточки, как на открытке. Занимает полоску у края, заголовок не закрывает. */
function sprig(ctx: Ctx, dark: boolean, dpr: number): void {
  const rnd = mulberry32(2027);
  firBranch(ctx, { x: -4, y: 0, angle: 0.08, length: 46, width: 8, bend: 0.06, snow: 0.5 }, FIR_TONES[dark ? 'dark' : 'light'], rnd);
  firBranch(ctx, { x: -2, y: -3, angle: 0.95, length: 24, width: 7, bend: -0.12, snow: 0.35 }, FIR_TONES[dark ? 'dark' : 'light'], rnd);
  glassBall(ctx, 10, 11, 4.8, '206 32 44', dpr);
  glassBall(ctx, 20, 8.5, 3.4, '236 178 56', dpr);
}

/**
 * Картинка углового украшения для ЛЕВОГО верхнего угла блока со скруглением `radius` (для правого её отражают). null — у этого
 * украшения нет угловой картинки (росток рисуется на краю блока вместе с лежащими лепестками) или холст недоступен.
 */
export function accentSprite(kind: AccentKind, radius: number, dark: boolean, dpr: number): HTMLCanvasElement | null {
  if (kind === 'sprout' || kind === 'none') return null;
  const img = document.createElement('canvas');
  img.width = Math.ceil(ACCENT_SIZE * dpr);
  img.height = Math.ceil(ACCENT_SIZE * dpr);
  const ctx = img.getContext('2d');
  if (!ctx) return null;
  ctx.scale(dpr, dpr);
  cornerClip(ctx, radius, ACCENT_SIZE);
  if (kind === 'frost') frost(ctx, radius, dark);
  else if (kind === 'fir') sprig(ctx, dark, dpr);
  else leaves(ctx, dark);
  return img;
}

/** Росток на краю блока: стебель и два листка. (x, y) — точка, из которой он растёт. */
export function paintSprout(ctx: Ctx, x: number, y: number, size: number, dark: boolean): void {
  const stem = dark ? '96 196 120' : '52 150 84';
  const blade = dark ? '134 220 150' : '86 184 110';
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = rgb(stem, 1);
  ctx.lineWidth = size * 0.11;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 1);
  ctx.quadraticCurveTo(size * 0.1, -size * 0.45, 0, -size * 0.8);
  ctx.stroke();
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(0, -size * (side < 0 ? 0.5 : 0.72));
    ctx.rotate(side * 0.95 - Math.PI / 2);
    ctx.fillStyle = rgb(side < 0 ? blade : stem, 1);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(size * 0.3, -size * 0.26, size * 0.62, 0);
    ctx.quadraticCurveTo(size * 0.3, size * 0.2, 0, 0);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}
