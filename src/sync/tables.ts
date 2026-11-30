import type { Budget, Category, Debt, Entity, RecurringRule, SavingsGoal, Settings, ShoppingItem, Transaction, Wallet } from '@/domain/types';

/**
 * ДОГОВОР между клиентом и базой: какие таблицы синхронизируются и как поля сущностей
 * (camelCase) отображаются на колонки Postgres (snake_case).
 * supabase/schema.sql ОБЯЗАН содержать ровно эти колонки (+ служебные user_id, server_seq, server_updated_at).
 */

/**
 * Порядок = порядок отправки (родители раньше детей). Таблицы, появившиеся позже всех (shopping_items, savings_goals), идут в конце:
 * облако, где раздел схемы ещё не выполнен, не останавливает синхронизацию остального раньше времени.
 */
export const SYNC_TABLES = [
  'settings',
  'wallets',
  'categories',
  'debts',
  'budgets',
  'recurring_rules',
  'transactions',
  'shopping_items',
  'savings_goals',
] as const;
export type SyncTableName = (typeof SYNC_TABLES)[number];

export type WireValue = string | number | boolean | null;
export type WireRow = Record<string, WireValue>;

/**
 * Служебная колонка ЗАПРОСА (в таблицах она всегда пустая): версия строки на сервере (server_seq), поверх которой сделана правка.
 * Сервер принимает правку существующей строки, только если эта версия всё ещё текущая (проверка и запись — compare-and-set),
 * иначе отвечает отказом 'conflict' (см. transport.ts). Значения: нет колонки / null — без проверки (старые клиенты, «последний побеждает»);
 * 0 — «строки на сервере нет»; n ≥ 1 — «строка на сервере в версии n».
 */
export const BASE_SEQ_COLUMN = 'base_seq';
/** Строка, пришедшая с сервера: плюс курсор. */
export type PulledRow = WireRow & { server_seq: number };

type ColType = 'uuid' | 'text' | 'int' | 'num' | 'ts' | 'date';
interface Col {
  field: string;
  column: string;
  type: ColType;
  nullable?: boolean;
  /**
   * Значение колонки, добавленной в схему позже (not null default …): так читается строка от сервера, где колонки ещё нет, и так
   * же сервер в памяти заполняет её, если клиент её не прислал. Пустое (null) значение этой колонки по-прежнему ошибка.
   */
  fallback?: string | number;
}

const COMMON: Col[] = [
  { field: 'id', column: 'id', type: 'uuid' },
  { field: 'createdAt', column: 'created_at', type: 'ts' },
  { field: 'clientUpdatedAt', column: 'client_updated_at', type: 'ts' },
  { field: 'deviceId', column: 'device_id', type: 'text' },
  { field: 'deletedAt', column: 'deleted_at', type: 'ts', nullable: true },
];

export interface TableSpec {
  /** Имя таблицы в схеме public */
  remote: string;
  columns: Col[];
}

export const TABLE_SPECS: Record<SyncTableName, TableSpec> = {
  settings: {
    remote: 'settings',
    columns: [
      ...COMMON,
      { field: 'baseCurrency', column: 'base_currency', type: 'text' },
      { field: 'locale', column: 'locale', type: 'text' },
      { field: 'weekStartsOn', column: 'week_starts_on', type: 'int' },
      { field: 'defaultWalletId', column: 'default_wallet_id', type: 'uuid', nullable: true },
      { field: 'weather', column: 'weather', type: 'text', nullable: true },
      { field: 'home', column: 'home', type: 'text', nullable: true },
    ],
  },
  wallets: {
    remote: 'wallets',
    columns: [
      ...COMMON,
      { field: 'name', column: 'name', type: 'text' },
      { field: 'currency', column: 'currency', type: 'text' },
      { field: 'kind', column: 'kind', type: 'text' },
      { field: 'openingBalanceMinor', column: 'opening_balance_minor', type: 'int' },
      { field: 'color', column: 'color', type: 'text' },
      { field: 'icon', column: 'icon', type: 'text' },
      { field: 'sortOrder', column: 'sort_order', type: 'int' },
      { field: 'archivedAt', column: 'archived_at', type: 'ts', nullable: true },
      { field: 'goalMinor', column: 'goal_minor', type: 'int', nullable: true },
      { field: 'goalOn', column: 'goal_on', type: 'date', nullable: true },
    ],
  },
  categories: {
    remote: 'categories',
    columns: [
      ...COMMON,
      { field: 'name', column: 'name', type: 'text' },
      { field: 'kind', column: 'kind', type: 'text' },
      { field: 'parentId', column: 'parent_id', type: 'uuid', nullable: true },
      { field: 'color', column: 'color', type: 'text' },
      { field: 'icon', column: 'icon', type: 'text' },
      { field: 'sortOrder', column: 'sort_order', type: 'int' },
      { field: 'archivedAt', column: 'archived_at', type: 'ts', nullable: true },
      { field: 'essential', column: 'essential', type: 'int', fallback: 0 },
      { field: 'daily', column: 'daily', type: 'int', fallback: 0 },
      { field: 'dailyLimitMinor', column: 'daily_limit_minor', type: 'int', nullable: true },
    ],
  },
  transactions: {
    remote: 'transactions',
    columns: [
      ...COMMON,
      { field: 'kind', column: 'kind', type: 'text' },
      { field: 'walletId', column: 'wallet_id', type: 'uuid' },
      { field: 'toWalletId', column: 'to_wallet_id', type: 'uuid', nullable: true },
      { field: 'amountMinor', column: 'amount_minor', type: 'int' },
      { field: 'toAmountMinor', column: 'to_amount_minor', type: 'int', nullable: true },
      { field: 'categoryId', column: 'category_id', type: 'uuid', nullable: true },
      { field: 'occurredOn', column: 'occurred_on', type: 'date' },
      { field: 'note', column: 'note', type: 'text' },
      { field: 'baseCurrency', column: 'base_currency', type: 'text' },
      { field: 'baseAmountMinor', column: 'base_amount_minor', type: 'int' },
      { field: 'fxRate', column: 'fx_rate', type: 'num', nullable: true },
      { field: 'fxSource', column: 'fx_source', type: 'text', nullable: true },
      { field: 'debtId', column: 'debt_id', type: 'uuid', nullable: true },
      { field: 'recurringRuleId', column: 'recurring_rule_id', type: 'uuid', nullable: true },
      { field: 'foreignCurrency', column: 'foreign_currency', type: 'text', nullable: true },
      { field: 'foreignAmountMinor', column: 'foreign_amount_minor', type: 'int', nullable: true },
      { field: 'debtAmountMinor', column: 'debt_amount_minor', type: 'int', nullable: true },
    ],
  },
  debts: {
    remote: 'debts',
    columns: [
      ...COMMON,
      { field: 'direction', column: 'direction', type: 'text' },
      { field: 'counterparty', column: 'counterparty', type: 'text' },
      { field: 'principalMinor', column: 'principal_minor', type: 'int' },
      { field: 'interestMinor', column: 'interest_minor', type: 'int', nullable: true },
      { field: 'interestRateBp', column: 'interest_rate_bp', type: 'int', nullable: true },
      { field: 'termMonths', column: 'term_months', type: 'int', nullable: true },
      { field: 'mergedIntoId', column: 'merged_into_id', type: 'uuid', nullable: true },
      { field: 'category', column: 'category', type: 'text', fallback: '' },
      { field: 'currency', column: 'currency', type: 'text' },
      { field: 'loanFxRate', column: 'loan_fx_rate', type: 'num', nullable: true },
      { field: 'loanFxBase', column: 'loan_fx_base', type: 'text', nullable: true },
      { field: 'openedOn', column: 'opened_on', type: 'date' },
      { field: 'dueOn', column: 'due_on', type: 'date', nullable: true },
      { field: 'note', column: 'note', type: 'text' },
      { field: 'closedAt', column: 'closed_at', type: 'ts', nullable: true },
      { field: 'archivedAt', column: 'archived_at', type: 'ts', nullable: true },
    ],
  },
  budgets: {
    remote: 'budgets',
    columns: [
      ...COMMON,
      { field: 'categoryId', column: 'category_id', type: 'uuid', nullable: true },
      { field: 'amountMinor', column: 'amount_minor', type: 'int' },
      { field: 'currency', column: 'currency', type: 'text' },
      { field: 'period', column: 'period', type: 'text' },
      { field: 'archivedAt', column: 'archived_at', type: 'ts', nullable: true },
    ],
  },
  recurring_rules: {
    remote: 'recurring_rules',
    columns: [
      ...COMMON,
      { field: 'kind', column: 'kind', type: 'text' },
      { field: 'walletId', column: 'wallet_id', type: 'uuid' },
      { field: 'toWalletId', column: 'to_wallet_id', type: 'uuid', nullable: true },
      { field: 'amountMinor', column: 'amount_minor', type: 'int' },
      { field: 'toAmountMinor', column: 'to_amount_minor', type: 'int', nullable: true },
      { field: 'categoryId', column: 'category_id', type: 'uuid', nullable: true },
      { field: 'debtId', column: 'debt_id', type: 'uuid', nullable: true },
      { field: 'debtAmountMinor', column: 'debt_amount_minor', type: 'int', nullable: true },
      { field: 'note', column: 'note', type: 'text' },
      { field: 'frequency', column: 'frequency', type: 'text' },
      { field: 'intervalN', column: 'interval_n', type: 'int' },
      { field: 'startOn', column: 'start_on', type: 'date' },
      { field: 'endOn', column: 'end_on', type: 'date', nullable: true },
      { field: 'autoPost', column: 'auto_post', type: 'int' },
      { field: 'archivedAt', column: 'archived_at', type: 'ts', nullable: true },
    ],
  },
  shopping_items: {
    remote: 'shopping_items',
    columns: [
      ...COMMON,
      { field: 'name', column: 'name', type: 'text' },
      { field: 'qtyMilli', column: 'qty_milli', type: 'int' },
      { field: 'unit', column: 'unit', type: 'text' },
      { field: 'priceMinor', column: 'price_minor', type: 'int', nullable: true },
      { field: 'checkedAt', column: 'checked_at', type: 'ts', nullable: true },
      { field: 'purchasedAt', column: 'purchased_at', type: 'ts', nullable: true },
      { field: 'transactionId', column: 'transaction_id', type: 'uuid', nullable: true },
    ],
  },
  savings_goals: {
    remote: 'savings_goals',
    columns: [
      ...COMMON,
      { field: 'name', column: 'name', type: 'text' },
      { field: 'targetMinor', column: 'target_minor', type: 'int' },
      { field: 'currency', column: 'currency', type: 'text' },
      { field: 'dueOn', column: 'due_on', type: 'date' },
      { field: 'walletId', column: 'wallet_id', type: 'uuid', nullable: true },
      { field: 'archivedAt', column: 'archived_at', type: 'ts', nullable: true },
    ],
  },
};

/** Колонки поздней схемы со значением по умолчанию (essential, daily, category): колонка → её значение по умолчанию. */
const LATE_DEFAULTS: ReadonlyMap<string, string | number> = new Map(
  Object.values(TABLE_SPECS).flatMap((spec) => spec.columns.flatMap((c) => (c.fallback !== undefined ? [[c.column, c.fallback] as const] : []))),
);

/**
 * В строке задано значение хотя бы в одной из колонок: такую строку без этих колонок не отправить, не потеряв значение.
 * Пустое значение и значение по умолчанию (essential = 0, daily = 0, category = '') не в счёт: сервер без колонки и так отдаёт его при чтении.
 */
export function hasLateValue(row: WireRow, columns: readonly string[]): boolean {
  return columns.some((c) => {
    const v = row[c];
    return v !== null && v !== undefined && v !== LATE_DEFAULTS.get(c);
  });
}

export type EntityOf<T extends SyncTableName> = T extends 'settings'
  ? Settings
  : T extends 'wallets'
    ? Wallet
    : T extends 'categories'
      ? Category
      : T extends 'debts'
        ? Debt
        : T extends 'budgets'
          ? Budget
          : T extends 'recurring_rules'
            ? RecurringRule
            : T extends 'shopping_items'
              ? ShoppingItem
              : T extends 'savings_goals'
                ? SavingsGoal
                : Transaction;

export class WireError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WireError';
  }
}

/**
 * Сущность → строка для отправки. user_id/server_seq сервер ставит сам; локальные поля (dirty и т.п.) не уходят.
 * baseSeq — версия строки на сервере, поверх которой сделана правка (см. BASE_SEQ_COLUMN); не задана — проверки версии не будет.
 */
export function toWire(table: SyncTableName, entity: Entity, baseSeq?: number): WireRow {
  const row: WireRow = {};
  const src = entity as unknown as Record<string, unknown>;
  for (const c of TABLE_SPECS[table].columns) {
    const v = src[c.field];
    row[c.column] = v === undefined ? (c.fallback ?? null) : (v as WireValue);
  }
  if (baseSeq !== undefined) row[BASE_SEQ_COLUMN] = baseSeq;
  return row;
}

/**
 * Строка с сервера → сущность. Метки времени приводятся к каноничному виду ISO-UTC с миллисекундами
 * (PostgREST отдаёт '2026-10-10T16:40:00.123456+00:00'). Бросает WireError, если обязательное поле пропало или не того типа.
 */
export function fromWire(table: SyncTableName, wire: Record<string, unknown>): { entity: Entity; serverSeq: number } {
  const out: Record<string, unknown> = {};
  for (const c of TABLE_SPECS[table].columns) {
    const raw = wire[c.column];
    // колонки нет в ответе (облако без раздела схемы): берём значение по умолчанию; пустое значение в самой колонке — ошибка
    if (raw === undefined && c.fallback !== undefined) {
      out[c.field] = c.fallback;
      continue;
    }
    if (raw === null || raw === undefined) {
      if (!c.nullable) throw new WireError(`${table}.${c.column}: обязательное поле пустое`);
      out[c.field] = null;
      continue;
    }
    switch (c.type) {
      case 'uuid':
      case 'text':
      case 'date':
        if (typeof raw !== 'string') throw new WireError(`${table}.${c.column}: ожидалась строка`);
        out[c.field] = raw;
        break;
      case 'int':
        if (typeof raw !== 'number' || !Number.isSafeInteger(raw)) throw new WireError(`${table}.${c.column}: ожидалось целое`);
        out[c.field] = raw;
        break;
      case 'num':
        if (typeof raw !== 'number' || !Number.isFinite(raw)) throw new WireError(`${table}.${c.column}: ожидалось число`);
        out[c.field] = raw;
        break;
      case 'ts': {
        const t = typeof raw === 'string' ? Date.parse(raw) : NaN;
        if (Number.isNaN(t)) throw new WireError(`${table}.${c.column}: ожидалась дата-время`);
        out[c.field] = new Date(t).toISOString();
        break;
      }
    }
  }
  const seq = wire['server_seq'];
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq)) throw new WireError(`${table}.server_seq: ожидалось целое`);
  return { entity: out as unknown as Entity, serverSeq: seq };
}
