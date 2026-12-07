import type { SnowQuality, SnowTier } from '../season';

/**
 * Какой режим снега включить. «Авто» смотрит на устройство (ядра, память, экономия трафика и заряда, есть ли настоящий WebGL), а потом —
 * на деле: если снег устойчиво не успевает рисоваться (FrameGuard), режим понижается до конца сеанса. Запоминается только второе
 * понижение подряд с того же режима — тогда следующий запуск сразу начинается ниже; через 7 дней «Авто» пробует снова. Так режим
 * энергосбережения или тяжёлый старт не держат мощный телефон на «Лёгком» надолго.
 */

export interface DeviceHints {
  cores: number;
  /** Память, ГБ (navigator.deviceMemory); null — браузер не говорит (Safari, Firefox). */
  memoryGb: number | null;
  saveData: boolean;
  lowBattery: boolean;
  webgl: 'none' | 'software' | 'hardware';
}

export function pickTier(h: DeviceHints): SnowTier {
  if (h.saveData || h.lowBattery) return 'lite';
  if (h.cores <= 2 || (h.memoryGb !== null && h.memoryGb <= 2)) return 'lite';
  if (h.webgl === 'hardware' && h.cores >= 6 && (h.memoryGb === null || h.memoryGb >= 4)) return 'cinema';
  return 'live';
}

export const lower = (t: SnowTier): SnowTier => (t === 'cinema' ? 'live' : 'lite');
const RANK: Readonly<Record<SnowTier, number>> = { lite: 0, live: 1, cinema: 2 };
const WEEK = 7 * 86_400_000;

/**
 * Память о понижениях «Авто»: с какого режима начинались сеансы, до какого спускались, сколько сеансов подряд и когда последний раз.
 * Считаются сеансы, а не шаги: «Кино» → «Живой» → «Лёгкий» за один запуск — одно понижение.
 */
export interface DemoteMemo {
  from: SnowTier;
  to: SnowTier;
  count: number;
  at: number;
}

const lowest = (a: SnowTier, b: SnowTier): SnowTier => (RANK[a] <= RANK[b] ? a : b);
const fresh = (memo: DemoteMemo | null, now: number): memo is DemoteMemo => memo !== null && now - memo.at < WEEK;

/** Два сеанса подряд не тянули — следующий запуск сразу с того режима, до которого спускались. */
export function capByMemo(tier: SnowTier, memo: DemoteMemo | null, now: number): SnowTier {
  if (!fresh(memo, now) || memo.count < 2) return tier;
  return lowest(tier, memo.to);
}

/**
 * Сеанс, начатый с `start`, спустился до `reached`. `base` — память на начало сеанса: каждое следующее понижение того же сеанса
 * считается от неё же, поэтому шаги одного сеанса не множат счёт и не затирают друг друга.
 */
export function afterDemotion(base: DemoteMemo | null, start: SnowTier, reached: SnowTier, now: number): DemoteMemo {
  if (fresh(base, now)) {
    // уже ограничены и тормозим и на нижнем режиме: ограничение не снимается, а опускается ниже
    if (base.count >= 2 && RANK[start] <= RANK[base.to]) return { from: base.from, to: lowest(base.to, reached), count: base.count, at: now };
    if (base.from === start) return { from: start, to: lowest(base.to, reached), count: base.count + 1, at: now };
  }
  return { from: start, to: reached, count: 1, at: now };
}

/** Сеанс, начатый с `start`, прошёл без тормозов: серия понижений с этого режима прерывается (ограниченный сеанс её не трогает). */
export const afterStable = (memo: DemoteMemo | null, start: SnowTier): DemoteMemo | null => (memo && memo.from === start ? null : memo);

export interface Resolved {
  tier: SnowTier;
  fps: 30 | 60;
  /** Выбрано «Авто»: тогда при тормозах режим понижается. */
  auto: boolean;
}

/** Режим и частота кадров: «Авто» — по устройству и памяти о понижениях, 30 кадров/с; ручной выбор — как выбран, 60 кадров/с. */
export function resolveTier(q: SnowQuality, h: DeviceHints, memo: DemoteMemo | null, now: number): Resolved {
  if (q !== 'auto') return { tier: q === 'cinema' && h.webgl === 'none' ? 'live' : q, fps: 60, auto: false };
  return { tier: capByMemo(pickTier(h), memo, now), fps: 30, auto: true };
}

/** Сколько первых миллисекунд после запуска не считаются (страница ещё грузится). */
const WARMUP = 1000;
/** За какое окно считается частота кадров, мс. */
const WINDOW = 2000;
/** Перерыв между кадрами больше этого — вкладка спала или браузер стоял; это не тормоза. */
const GAP = 250;

/** Следит за частотой кадров: frame(now) → true, когда за последние 2 с она устойчиво ниже 75 % от цели. */
export class FrameGuard {
  private times: number[] = [];
  private start = 0;
  private last: number | null = null;

  constructor(private readonly targetFps: number) {}

  reset(now: number): void {
    this.times = [];
    this.start = now;
    this.last = null;
  }

  frame(now: number): boolean {
    if (this.last !== null && now - this.last > GAP) {
      this.reset(now);
      this.last = now;
      return false;
    }
    this.last = now;
    const from = this.start + WARMUP;
    if (now < from) return false;
    this.times.push(now);
    while (this.times.length > 0 && this.times[0]! < now - WINDOW) this.times.shift();
    if (now - from < WINDOW) return false;
    return this.times.length / (WINDOW / 1000) < this.targetFps * 0.75;
  }
}

/* ───────────── Чтение с устройства ───────────── */

const MEMO_KEY = 'finora-snow-demote';

function readWebgl(): DeviceHints['webgl'] {
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return 'none';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|software|softpipe/i.test(renderer) ? 'software' : 'hardware';
  } catch {
    return 'none';
  }
}

interface NavigatorHints {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
  getBattery?: () => Promise<{ level: number; charging: boolean }>;
}

/** Подсказки устройства. Асинхронно: заряд браузер сообщает только обещанием (и не всякий браузер). */
export async function readHints(): Promise<DeviceHints> {
  const nav = navigator as Navigator & NavigatorHints;
  let lowBattery = false;
  try {
    const b = await nav.getBattery?.();
    lowBattery = !!b && !b.charging && b.level <= 0.2;
  } catch {
    /* заряд неизвестен — не низкий */
  }
  return {
    cores: nav.hardwareConcurrency || 4,
    memoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    saveData: nav.connection?.saveData === true,
    lowBattery,
    webgl: readWebgl(),
  };
}

const isTier = (v: unknown): v is SnowTier => v === 'lite' || v === 'live' || v === 'cinema';

export function readMemo(): DemoteMemo | null {
  try {
    const raw = localStorage.getItem(MEMO_KEY);
    if (!raw) return null;
    const m = JSON.parse(raw) as Partial<DemoteMemo>;
    if (isTier(m.from) && typeof m.count === 'number' && typeof m.at === 'number') {
      // в первой версии записи не было «до какого»: тогда — до режима ниже
      return { from: m.from, to: isTier(m.to) ? m.to : lower(m.from), count: m.count, at: m.at };
    }
  } catch {
    /* испорчено или недоступно — памяти нет */
  }
  return null;
}

export function writeMemo(m: DemoteMemo | null): void {
  try {
    if (m) localStorage.setItem(MEMO_KEY, JSON.stringify(m));
    else localStorage.removeItem(MEMO_KEY);
  } catch {
    /* не сохранилось — не страшно */
  }
}
