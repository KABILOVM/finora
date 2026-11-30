import { ADJUSTMENT_SOURCE } from '@/domain/adjustment';
import { isValidCurrencyCode } from '@/domain/currency';
import { isMinor } from '@/domain/money';
import { readHome, stringifyHome } from '@/domain/homeLayout';
import { readWeather, stringifyWeather } from '@/domain/weatherPlaces';
import type {
  CategoryKind,
  CurrencyCode,
  IsoDate,
  IsoDateTime,
  Minor,
  TxKind,
  UUID,
  WalletKind,
} from '@/domain/types';
import { fail } from './errors';

/**
 * Чистые проверки полей. Одни и те же правила работают и для репозиториев (ввод пользователя),
 * и для импорта резервной копии (чужой файл). Тексты ошибок — по-русски, годятся для показа человеку.
 */

export const WALLET_KINDS: readonly WalletKind[] = ['cash', 'card', 'bank', 'savings', 'other'];
export const CATEGORY_KINDS: readonly CategoryKind[] = ['expense', 'income'];
export const TX_KINDS: readonly TxKind[] = ['expense', 'income', 'transfer'];

/** Откуда может быть взят курс при ручной/сетевой передаче. 'same' ставит только сама база (валюта кошелька = базовая). */
export const FX_SOURCES: readonly string[] = ['nbt', 'server', 'api', 'manual', 'cached', 'trip'];

export const LIMITS = {
  name: 60,
  note: 500,
  short: 32,
  id: 64,
  deviceId: 64,
} as const;

/**
 * Границы чисел — ровно как CHECK в supabase/schema.sql (все включительно). Сервер отвергает запись за границей навсегда,
 * поэтому клиент не должен её принимать: иначе строка осталась бы только на этом устройстве (карантин синхронизации).
 */
export const MINOR_LIMIT = 1_000_000_000_000_000; // 1e15: помещается в безопасное целое JavaScript с большим запасом
/** transactions.amount_minor и transactions.to_amount_minor: от 1 до 1e15. */
export const AMOUNT_MIN = 1;
export const AMOUNT_MAX = MINOR_LIMIT;
/** transactions.base_amount_minor: от 0 до 1e15. */
export const BASE_AMOUNT_MIN = 0;
export const BASE_AMOUNT_MAX = MINOR_LIMIT;
/** wallets.opening_balance_minor: от −1e15 до 1e15. */
export const OPENING_BALANCE_MIN = -MINOR_LIMIT;
export const OPENING_BALANCE_MAX = MINOR_LIMIT;
/** wallets.sort_order и categories.sort_order: от −1e15 до 1e15. */
/** Цель накопления: от 1 до 1e15 (как CHECK wallets_goal_minor на сервере). */
export const GOAL_MIN = 1;
export const GOAL_MAX = MINOR_LIMIT;
export const SORT_ORDER_MIN = -MINOR_LIMIT;
export const SORT_ORDER_MAX = MINOR_LIMIT;

/** 1000000000000000 → «1 000 000 000 000 000» (для текстов ошибок). */
export function formatLimit(n: number): string {
  const body = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return n < 0 ? `−${body}` : body;
}

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v) as unknown;
  return proto === Object.prototype || proto === null;
}

export function reqObject(v: unknown, label: string): Record<string, unknown> {
  if (!isPlainObject(v)) fail(`${label}: ожидался объект`);
  return v;
}

/** Postgres не хранит символ NUL (\u0000) в тексте: сервер отвергнет такую строку навсегда. */
export function hasNul(v: string): boolean {
  return v.includes('\u0000');
}

/**
 * Одинокий суррогат UTF-16: «половинка» символа, чаще всего обрезанный смайлик (…😀 → …\uD83D). В настоящем тексте
 * (UTF-8) такого символа нет: при отправке в облако он превратился бы в «�» и запись разошлась бы с телефоном.
 * Целая пара (😀 = 😀) — нормальный символ и допустима. Без lookbehind: старый Safari его не разбирает.
 */
export function hasLoneSurrogate(v: string): boolean {
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = v.charCodeAt(i + 1); // за концом строки — NaN, условие ниже ложно
      if (next >= 0xdc00 && next <= 0xdfff) {
        i++; // верная пара
        continue;
      }
      return true;
    }
    if (c >= 0xdc00 && c <= 0xdfff) return true; // «хвост» без «головы»
  }
  return false;
}

export const LONE_SURROGATE_TEXT = 'Некорректный символ в тексте';

export function reqText(v: unknown, label: string, max: number, min = 1): string {
  if (typeof v !== 'string') fail(`${label}: ожидался текст`);
  if (hasNul(v)) fail(`${label}: в тексте не должно быть нулевого символа (он не сохраняется в базе)`);
  if (hasLoneSurrogate(v)) fail(`${label}: ${LONE_SURROGATE_TEXT} — возможно, обрезан смайлик. Удалите его и повторите`);
  const s = v.trim();
  if (s.length < min || s.length > max) {
    fail(min === 0 ? `${label}: не длиннее ${max} символов` : `${label}: от ${min} до ${max} символов`);
  }
  return s;
}

export function reqEnum<T extends string>(v: unknown, label: string, allowed: readonly T[]): T {
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) {
    fail(`${label}: допустимо только ${allowed.join(', ')}`);
  }
  return v as T;
}

export function reqSafeInt(v: unknown, label: string, min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) fail(`${label}: ожидалось целое число`);
  if (v < min || v > max) {
    const custom = min !== Number.MIN_SAFE_INTEGER || max !== Number.MAX_SAFE_INTEGER;
    fail(custom ? `${label}: допустимо от ${formatLimit(min)} до ${formatLimit(max)}` : `${label}: вне допустимых границ`);
  }
  return v === 0 ? 0 : v; // убираем -0
}

export function reqMinor(v: unknown, label: string): Minor {
  if (!isMinor(v)) fail(`${label}: ожидалось целое безопасное число`);
  return v === 0 ? 0 : v;
}

/** Сумма в минорных единицах в границах [min, max] (границы сервера, см. выше). */
export function reqMinorInRange(v: unknown, label: string, min: number, max: number): Minor {
  const n = reqMinor(v, label);
  if (n < min || n > max) {
    fail(`${label}: допустимо от ${formatLimit(min)} до ${formatLimit(max)} минимальных единиц валюты (дирамов, центов)`);
  }
  return n;
}

/** Сумма операции: целое от 1 до 1e15 (как CHECK на сервере). */
export function reqPositiveMinor(v: unknown, label: string): Minor {
  const n = reqMinor(v, label);
  if (n <= 0) fail(`${label}: должна быть больше нуля`);
  if (n > AMOUNT_MAX) {
    fail(`${label} слишком велика: допустимо не больше ${formatLimit(AMOUNT_MAX)} минимальных единиц валюты (дирамов, центов)`);
  }
  return n;
}

export function reqCurrency(v: unknown, label: string): CurrencyCode {
  if (!isValidCurrencyCode(v)) fail(`${label}: ожидался код валюты из трёх заглавных латинских букв (например TJS)`);
  return v;
}

const ID_RE = /^[0-9A-Za-z][0-9A-Za-z_-]{0,63}$/;

export function reqId(v: unknown, label: string): UUID {
  if (typeof v !== 'string' || !ID_RE.test(v)) fail(`${label}: некорректный идентификатор`);
  return v;
}

export function optId(v: unknown, label: string): UUID | null {
  return v === null || v === undefined ? null : reqId(v, label);
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Границы даты операции — ровно как CHECK transactions_occurred_on в supabase/schema.sql (обе включительно). */
export const MIN_OCCURRED_ON: IsoDate = '2000-01-01';
export const MAX_OCCURRED_ON: IsoDate = '2100-01-01';

/** Настоящая календарная дата YYYY-MM-DD (без проверки границ); 31 февраля — не дата. */
function isCalendarDate(s: unknown): s is IsoDate {
  if (typeof s !== 'string') return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** Настоящая дата в границах сервера (2000-01-01 … 2100-01-01): запись с другой датой сервер отвергнет навсегда. */
export function isRealDate(s: unknown): s is IsoDate {
  // строки одинаковой длины и формата сравниваются как даты
  return isCalendarDate(s) && s >= MIN_OCCURRED_ON && s <= MAX_OCCURRED_ON;
}

export function reqDate(v: unknown, label: string): IsoDate {
  if (!isCalendarDate(v)) fail(`${label}: ожидалась настоящая дата в виде ГГГГ-ММ-ДД`);
  if (!isRealDate(v)) fail(`${label}: допустимы даты с ${MIN_OCCURRED_ON} по ${MAX_OCCURRED_ON}`);
  return v;
}

const STAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Каноничная метка времени 'YYYY-MM-DDTHH:mm:ss.sssZ' — только такая сравнивается как строка корректно. */
export function isCanonicalStamp(s: unknown): s is IsoDateTime {
  if (typeof s !== 'string' || !STAMP_RE.test(s)) return false;
  const ms = Date.parse(s);
  return !Number.isNaN(ms) && new Date(ms).toISOString() === s;
}

export function reqStamp(v: unknown, label: string): IsoDateTime {
  if (!isCanonicalStamp(v)) fail(`${label}: ожидалась метка времени вида 2026-10-10T16:40:00.123Z`);
  return v;
}

export function optStamp(v: unknown, label: string): IsoDateTime | null {
  return v === null || v === undefined ? null : reqStamp(v, label);
}

/**
 * Курс помещается в колонку fx_rate numeric(20, 10): после округления до 10 знаков он больше нуля и меньше 1e10.
 * Иначе сервер отвергнет операцию навсегда («numeric field overflow» или CHECK fx_rate > 0).
 */
function isStorableRate(rate: unknown): rate is number {
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return false;
  const stored = Number(rate.toFixed(10));
  return stored > 0 && stored < 10_000_000_000;
}

const FX_RATE_RANGE_TEXT = 'ожидалось число больше нуля (от 0,0000000001 до 9 999 999 999)';

/** Курс, переданный вызывающим кодом. */
export function parseFx(v: unknown): { rate: number; source: string } {
  const o = reqObject(v, 'Курс');
  const rate = o['rate'];
  if (!isStorableRate(rate)) fail(`Курс: ${FX_RATE_RANGE_TEXT}`);
  const source = o['source'];
  if (typeof source !== 'string' || !FX_SOURCES.includes(source)) {
    fail(`Источник курса: допустимо только ${FX_SOURCES.join(', ')}`);
  }
  return { rate, source };
}

// ───────────────────────── сущности ─────────────────────────

export interface WalletData {
  name: string;
  currency: CurrencyCode;
  kind: WalletKind;
  openingBalanceMinor: Minor;
  color: string;
  icon: string;
  sortOrder: number;
  archivedAt: IsoDateTime | null;
  goalMinor: Minor | null;
  goalOn: IsoDate | null;
}

export function parseWalletData(raw: Record<string, unknown>): WalletData {
  // Цели может не быть вовсе: старые строки, бэкапы и ответы сервера без этих полей — это «цели нет» (undefined → null)
  const goalMinor = raw['goalMinor'] == null ? null : reqMinorInRange(raw['goalMinor'], 'Цель накопления', GOAL_MIN, GOAL_MAX);
  const goalOn = raw['goalOn'] == null ? null : reqDate(raw['goalOn'], 'Срок цели');
  if (goalOn !== null && goalMinor === null) fail('Срок цели указан без суммы: укажите, сколько хотите накопить');
  return {
    name: reqText(raw['name'], 'Название кошелька', LIMITS.name),
    currency: reqCurrency(raw['currency'], 'Валюта кошелька'),
    kind: reqEnum(raw['kind'], 'Вид кошелька', WALLET_KINDS),
    openingBalanceMinor: reqMinorInRange(raw['openingBalanceMinor'], 'Начальный остаток', OPENING_BALANCE_MIN, OPENING_BALANCE_MAX),
    color: reqText(raw['color'], 'Цвет кошелька', LIMITS.short),
    icon: reqText(raw['icon'], 'Значок кошелька', LIMITS.short),
    sortOrder: reqSafeInt(raw['sortOrder'], 'Порядок кошелька', SORT_ORDER_MIN, SORT_ORDER_MAX),
    archivedAt: optStamp(raw['archivedAt'], 'Дата архивации кошелька'),
    goalMinor,
    goalOn,
  };
}

export interface CategoryData {
  name: string;
  kind: CategoryKind;
  parentId: UUID | null;
  color: string;
  icon: string;
  sortOrder: number;
  archivedAt: IsoDateTime | null;
  /** 1 — обязательная категория (цели накопления её не урезают); у доходных всегда 0. */
  essential: 0 | 1;
  /** 1 — «ежедневная» категория (её траты входят в среднюю трату в день); у доходных всегда 0. */
  daily: 0 | 1;
  /** Лимит в день для ежедневной категории; null — лимита нет. Бывает только при daily = 1. */
  dailyLimitMinor: Minor | null;
}

/**
 * «Обязательная» категория: нет поля (старые строки, копии и устройства до этой возможности) — нет; true/1 — да, false/0 — нет.
 * Доходная категория не бывает обязательной: у неё всегда 0 (понять, что «урезать» в доходах, нечего).
 */
export function parseEssential(v: unknown, kind: CategoryKind): 0 | 1 {
  if (v === undefined || v === null || v === false || v === 0) return 0;
  if (v === true || v === 1) return kind === 'expense' ? 1 : 0;
  return fail('Обязательная категория: ожидалось «да» или «нет»');
}

/**
 * «Ежедневная» категория: нет поля (старые строки, копии и устройства до этой возможности) — нет; true/1 — да, false/0 — нет.
 * Доходная категория не бывает ежедневной: у неё всегда 0.
 */
export function parseDaily(v: unknown, kind: CategoryKind): 0 | 1 {
  if (v === undefined || v === null || v === false || v === 0) return 0;
  if (v === true || v === 1) return kind === 'expense' ? 1 : 0;
  return fail('Ежедневная категория: ожидалось «да» или «нет»');
}

/**
 * Лимит в день: нет поля или null — лимита нет; иначе целое от 1 до предела суммы и только у ежедневной категории
 * (лимит без отметки «ежедневная» в среднюю трату в день не попадёт, поэтому считается ошибкой, а не молча теряется).
 */
export function parseDailyLimit(v: unknown, daily: 0 | 1): Minor | null {
  if (v === undefined || v === null) return null;
  const n = reqPositiveMinor(v, 'Дневной лимит');
  if (daily !== 1) return fail('Дневной лимит бывает только у ежедневной категории');
  return n;
}

export function parseCategoryData(raw: Record<string, unknown>): CategoryData {
  const kind = reqEnum(raw['kind'], 'Вид категории', CATEGORY_KINDS);
  const daily = parseDaily(raw['daily'], kind);
  return {
    name: reqText(raw['name'], 'Название категории', LIMITS.name),
    kind,
    parentId: optId(raw['parentId'], 'Родительская категория'),
    color: reqText(raw['color'], 'Цвет категории', LIMITS.short),
    icon: reqText(raw['icon'], 'Значок категории', LIMITS.short),
    sortOrder: reqSafeInt(raw['sortOrder'], 'Порядок категории', SORT_ORDER_MIN, SORT_ORDER_MAX),
    archivedAt: optStamp(raw['archivedAt'], 'Дата архивации категории'),
    essential: parseEssential(raw['essential'], kind),
    daily,
    dailyLimitMinor: parseDailyLimit(raw['dailyLimitMinor'], daily),
  };
}

export interface TxFields {
  kind: TxKind;
  walletId: UUID;
  toWalletId: UUID | null;
  amountMinor: Minor;
  toAmountMinor: Minor | null;
  categoryId: UUID | null;
  occurredOn: IsoDate;
  note: string;
  /** Долг, к которому относится операция (только расход/доход). */
  debtId: UUID | null;
  /** Регулярный платёж, по которому создана операция. */
  recurringRuleId: UUID | null;
  /** «Сумма в валюте» (оплата картой в другой валюте): оба поля вместе или оба пусты; у перевода их нет. */
  foreignCurrency: CurrencyCode | null;
  foreignAmountMinor: Minor | null;
  /**
   * Сумма в валюте ДОЛГА (платёж в USD-долг с сомони-кошелька): только у операции с долгом. Что она нужна именно при разных валютах
   * кошелька и долга (и не нужна при одинаковых), проверяет checkDebtLink — для этого нужна база.
   */
  debtAmountMinor: Minor | null;
}

/**
 * Проверка полей операции, не требующая базы: типы, границы, согласованность вида (перевод/расход/доход).
 * requireToAmount — для готовых строк (импорт): у перевода обязана быть сумма зачисления.
 */
export function parseTxFields(raw: Record<string, unknown>, opts: { requireToAmount?: boolean } = {}): TxFields {
  const kind = reqEnum(raw['kind'], 'Вид операции', TX_KINDS);
  const walletId = reqId(raw['walletId'], 'Кошелёк');
  const amountMinor = reqPositiveMinor(raw['amountMinor'], 'Сумма');
  const occurredOn = reqDate(raw['occurredOn'], 'Дата операции');
  const noteRaw = raw['note'];
  const note = noteRaw === undefined || noteRaw === null ? '' : reqText(noteRaw, 'Заметка', LIMITS.note, 0);
  const categoryId = optId(raw['categoryId'], 'Категория');
  const toWalletId = optId(raw['toWalletId'], 'Кошелёк зачисления');
  const toAmountRaw = raw['toAmountMinor'];
  const toAmountMinor =
    toAmountRaw === null || toAmountRaw === undefined ? null : reqPositiveMinor(toAmountRaw, 'Сумма зачисления');
  const debtId = optId(raw['debtId'], 'Долг');
  const recurringRuleId = optId(raw['recurringRuleId'], 'Регулярный платёж');
  const foreignCurrencyRaw = raw['foreignCurrency'];
  const foreignAmountRaw = raw['foreignAmountMinor'];
  const foreignCurrency = foreignCurrencyRaw === null || foreignCurrencyRaw === undefined ? null : reqCurrency(foreignCurrencyRaw, 'Валюта суммы в валюте');
  const foreignAmountMinor =
    foreignAmountRaw === null || foreignAmountRaw === undefined ? null : reqPositiveMinor(foreignAmountRaw, 'Сумма в валюте');
  if ((foreignCurrency === null) !== (foreignAmountMinor === null)) fail('Сумма в валюте: укажите и валюту, и сумму');
  const debtAmountRaw = raw['debtAmountMinor'];
  const debtAmountMinor = debtAmountRaw === null || debtAmountRaw === undefined ? null : reqPositiveMinor(debtAmountRaw, 'Сумма в валюте долга');
  if (debtAmountMinor !== null && debtId === null) fail('Сумма в валюте долга бывает только у операции по долгу');

  if (kind === 'transfer') {
    if (toWalletId === null) fail('Перевод: укажите кошелёк зачисления');
    if (toWalletId === walletId) fail('Перевод: кошелёк зачисления должен отличаться от кошелька списания');
    if (categoryId !== null) fail('У перевода не бывает категории');
    if (opts.requireToAmount && toAmountMinor === null) fail('Перевод: не указана сумма зачисления');
    if (debtId !== null) fail('У перевода не бывает долга: долг связывают только с расходом или доходом');
    if (foreignCurrency !== null) fail('У перевода не бывает суммы в валюте');
  } else {
    if (toWalletId !== null) fail('Кошелёк зачисления бывает только у перевода');
    if (toAmountMinor !== null) fail('Сумма зачисления бывает только у перевода');
  }
  return { kind, walletId, toWalletId, amountMinor, toAmountMinor, categoryId, occurredOn, note, debtId, recurringRuleId, foreignCurrency, foreignAmountMinor, debtAmountMinor };
}

/**
 * Перевод между кошельками ОДНОЙ валюты не может зачислить больше, чем списал: разница — только комиссия (меньше).
 * Иначе деньги появились бы из воздуха (чаще всего это лишний ноль в поле «зачислено»).
 * Для разных валют суммы независимы: разницу задаёт курс обмена.
 */
export function transferCreatesMoney(
  fromCurrency: CurrencyCode,
  toCurrency: CurrencyCode,
  amountMinor: Minor,
  toAmountMinor: Minor | null,
): boolean {
  return fromCurrency === toCurrency && toAmountMinor !== null && toAmountMinor > amountMinor;
}

export const TRANSFER_CREATES_MONEY_TEXT =
  'Перевод между кошельками одной валюты: сумма зачисления не может быть больше суммы списания (комиссия её уменьшает, но не увеличивает)';

export interface TxSnapshot {
  baseCurrency: CurrencyCode;
  baseAmountMinor: Minor;
  fxRate: number | null;
  fxSource: string | null;
}

/** Проверка снимка базовой валюты у готовой операции. */
export function parseTxSnapshot(kind: TxKind, amountMinor: Minor, raw: Record<string, unknown>): TxSnapshot {
  const baseCurrency = reqCurrency(raw['baseCurrency'], 'Базовая валюта операции');
  const baseAmountMinor = reqMinorInRange(raw['baseAmountMinor'], 'Сумма в базовой валюте', BASE_AMOUNT_MIN, BASE_AMOUNT_MAX);
  const rate = raw['fxRate'] ?? null;
  const source = raw['fxSource'] ?? null;
  if (kind === 'transfer') {
    // baseAmountMinor перевода = КОМИССИЯ в базовой валюте (0 — без комиссии и для обмена валют). Комиссия бывает только там,
    // где сумма зачисления меньше суммы списания; курс и источник у перевода всегда пусты.
    if (baseAmountMinor > 0) {
      const to = raw['toAmountMinor'];
      if (typeof to !== 'number' || !(to < amountMinor)) fail('Перевод: комиссия указана, но сумма зачисления не меньше суммы списания');
    }
    if (rate !== null || source !== null) fail('Перевод: курс не используется');
    return { baseCurrency, baseAmountMinor, fxRate: null, fxSource: null };
  }
  if (!isStorableRate(rate)) fail(`Курс операции: ${FX_RATE_RANGE_TEXT}`);
  if (typeof source !== 'string' || !(source === 'same' || source === ADJUSTMENT_SOURCE || FX_SOURCES.includes(source))) {
    fail('Источник курса операции: неизвестное значение');
  }
  if (source === 'same' && (rate !== 1 || baseAmountMinor !== amountMinor)) {
    fail('Операция в базовой валюте: курс должен быть 1, а сумма совпадать');
  }
  return { baseCurrency, baseAmountMinor, fxRate: rate, fxSource: source };
}

export interface SettingsData {
  baseCurrency: CurrencyCode;
  locale: 'ru';
  weekStartsOn: 0 | 1;
  defaultWalletId: UUID | null;
  weather: string | null;
  home: string | null;
}

export function parseSettingsData(raw: Record<string, unknown>): SettingsData {
  const week = reqSafeInt(raw['weekStartsOn'], 'Первый день недели', 0, 1);
  if (raw['locale'] !== 'ru') fail('Язык: поддерживается только русский');
  return {
    baseCurrency: reqCurrency(raw['baseCurrency'], 'Базовая валюта'),
    locale: 'ru',
    weekStartsOn: week === 1 ? 1 : 0,
    defaultWalletId: optId(raw['defaultWalletId'], 'Кошелёк по умолчанию'),
    weather: optWeather(raw['weather']),
    home: optHome(raw['home']),
  };
}

/** Города для погоды: нет (undefined/null) → null; иначе допустимый текст в каноническом виде (так одинаковое не плодит правки). */
function optWeather(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const r = readWeather(v);
  if (!r.ok) return fail(`Города для погоды: ${r.error}`);
  return stringifyWeather(r.places);
}

/** Раскладка «Главной»: нет (undefined/null) → null; иначе допустимый текст в каноническом виде. */
function optHome(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const r = readHome(v);
  if (!r.ok) return fail(`Раскладка главной: ${r.error}`);
  return stringifyHome(r.items);
}

export interface SyncData {
  id: UUID;
  createdAt: IsoDateTime;
  clientUpdatedAt: IsoDateTime;
  deviceId: string;
  deletedAt: IsoDateTime | null;
}

export function parseSyncData(raw: Record<string, unknown>): SyncData {
  const deviceId = raw['deviceId'];
  if (typeof deviceId !== 'string' || deviceId.length < 1 || deviceId.length > LIMITS.deviceId || /\s/.test(deviceId) || hasNul(deviceId) || hasLoneSurrogate(deviceId)) {
    fail('Устройство: некорректный идентификатор');
  }
  return {
    id: reqId(raw['id'], 'Идентификатор записи'),
    createdAt: reqStamp(raw['createdAt'], 'Дата создания'),
    clientUpdatedAt: reqStamp(raw['clientUpdatedAt'], 'Дата изменения'),
    deviceId,
    deletedAt: optStamp(raw['deletedAt'], 'Дата удаления'),
  };
}

/** Строгое сравнение версий записи: (clientUpdatedAt, deviceId). Отрицательное — a старше b, 0 — одна и та же версия. */
export function compareVersion(
  a: { clientUpdatedAt: string; deviceId: string },
  b: { clientUpdatedAt: string; deviceId: string },
): number {
  if (a.clientUpdatedAt !== b.clientUpdatedAt) return a.clientUpdatedAt < b.clientUpdatedAt ? -1 : 1;
  if (a.deviceId !== b.deviceId) return a.deviceId < b.deviceId ? -1 : 1;
  return 0;
}
