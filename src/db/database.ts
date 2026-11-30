import Dexie, { type DexieOptions, type EntityTable, type Table } from 'dexie';
import type { Budget, Category, Debt, LocalRow, RecurringRule, SavingsGoal, Settings, ShoppingItem, Transaction, Wallet } from '@/domain/types';
import { SYNC_TABLES, type EntityOf, type SyncTableName } from '@/sync/tables';

/** Служебное значение в таблице meta: курсоры синхронизации, lastSyncedAt, последняя метка часов. */
export type MetaValue = string | number | boolean | null;
export interface MetaRow {
  key: string;
  value: MetaValue;
}

export const META_LAST_STAMP = 'lastStamp';
export const META_LAST_SYNCED_AT = 'lastSyncedAt';
export const cursorKey = (table: SyncTableName): string => `cursor:${table}`;
/**
 * Метка «таблицу надо забрать с сервера целиком». Пока она стоит, получение идёт с нуля, а не с курса: курс может переписать вкладка
 * со старой версией приложения, которая про метку не знает. Снимает метку только полный проход до конца таблицы (syncOps.finishResync).
 */
export const resyncKey = (table: SyncTableName): string => `resync:${table}`;

export function dbNameFor(userId: string): string {
  return `finora-v1-${userId}`;
}

/**
 * Локальная база устройства — источник истины для интерфейса (работает без сети).
 * У каждого пользователя на устройстве СВОЯ база: имя 'finora-v1-<userId>' (изоляция аккаунтов).
 *
 * Индексы:
 *  - dirty — что ждёт отправки; [dirty+clientUpdatedAt] — очередь отправки «старые первыми»;
 *  - transactions: occurredOn (периоды), walletId/toWalletId (история кошелька, проверки), categoryId,
 *    debtId (операции долга), recurringRuleId (операции по расписанию);
 *  - budgets: categoryId; debts: direction, closedAt, archivedAt; recurring_rules: startOn, archivedAt.
 *    shopping_items: purchasedAt (активные позиции), transactionId (чек расхода); savings_goals: walletId (цели кошелька).
 *    (Пустые значения null в индекс IndexedDB не попадают — для запросов «по значению» это то, что нужно.)
 * Остатки кошельков и остатки долгов НЕ хранятся (считаются из операций, см. domain/balances.ts и domain/debts.ts).
 *
 * Версии схемы (имя базы не меняется — данные остаются на месте):
 *  - 1: настройки, кошельки, категории, операции;
 *  - 2: + budgets, debts, recurring_rules, индексы debtId и recurringRuleId у операций. Старым операциям в upgrade()
 *    проставляется debtId = null и recurringRuleId = null (новые поля договора обязательны, а не «может не быть»);
 *  - 3: + shopping_items (список покупок);
 *  - 4: у кошельков цель накопления (goalMinor, goalOn — без индексов). Старым кошелькам в upgrade() проставляется null;
 *  - 5: у настроек города для погоды (weather — без индексов). Старым настройкам в upgrade() проставляется null;
 *  - 6: кошельки и настройки забираются с сервера заново: в upgrade() удаляются курсоры cursor:wallets и cursor:settings, а строкам
 *    этих таблиц, уже видевшим сервер, serverSeq = 0 (dirty, dirtyGroups и dirtyBase не трогаются). Прежняя версия получала их,
 *    отбрасывая незнакомые колонки (цель, города), и без этого первая же правка стёрла бы цель или города на сервере.
 *    Новая колонка в TABLE_SPECS требует такой же версии для своей таблицы (страж — tests/db/dexieUpgrade.test.ts).
 *  - 7: у долгов проценты (interestMinor, interestRateBp, termMonths — без индексов). Старым долгам в upgrade() проставляется null,
 *    а долги забираются с сервера заново (как в версии 6): прежняя версия получала их, отбрасывая незнакомые колонки.
 *  - 8: у долгов mergedIntoId (объединение с составляющими, без индекса). Старым долгам null, долги забираются с сервера заново.
 *  - 10: у операций «сумма в валюте» (foreignCurrency, foreignAmountMinor — без индексов). Старым операциям в upgrade() проставляется
 *    null, а операции забираются с сервера заново (как в версии 6): прежняя версия получала их, отбрасывая незнакомые колонки.
 *  - 9: + savings_goals (цели накопления в «Бюджетах»); у категорий essential («обязательная»: 0 старым), у долгов category
 *    (категория долга: '' старым, без индексов). Категории и долги забираются с сервера заново (как в версии 8).
 *  - 11: у категорий daily («ежедневная»: 0 старым) и dailyLimitMinor (дневной лимит: null старым), без индексов. Категории забираются
 *    с сервера заново (как в версии 9): прежняя версия получала их, отбрасывая незнакомые колонки daily и daily_limit_minor.
 *  - 12: у настроек раскладка «Главной» (home — без индексов). Старым настройкам null, настройки забираются с сервера заново
 *    (как в версии 6): прежняя версия получала их, отбрасывая незнакомую колонку home.
 *  - 13: сумма в валюте долга у операций и регулярных платежей (debtAmountMinor) и курс займа у долгов (loanFxRate, loanFxBase) —
 *    без индексов. Старым строкам null, три таблицы забираются с сервера заново (как в версии 6): прежняя версия получала их,
 *    отбрасывая незнакомые колонки.
 */
export class FinoraDB extends Dexie {
  declare settings: EntityTable<LocalRow<Settings>, 'id'>;
  declare wallets: EntityTable<LocalRow<Wallet>, 'id'>;
  declare categories: EntityTable<LocalRow<Category>, 'id'>;
  declare transactions: EntityTable<LocalRow<Transaction>, 'id'>;
  declare debts: EntityTable<LocalRow<Debt>, 'id'>;
  declare budgets: EntityTable<LocalRow<Budget>, 'id'>;
  declare recurring_rules: EntityTable<LocalRow<RecurringRule>, 'id'>;
  declare shopping_items: EntityTable<LocalRow<ShoppingItem>, 'id'>;
  declare savings_goals: EntityTable<LocalRow<SavingsGoal>, 'id'>;
  declare meta: EntityTable<MetaRow, 'key'>;

  constructor(userId: string, options?: DexieOptions) {
    super(dbNameFor(userId), options);
    this.version(1).stores({
      settings: 'id, dirty, [dirty+clientUpdatedAt]',
      wallets: 'id, dirty, sortOrder, [dirty+clientUpdatedAt]',
      categories: 'id, dirty, kind, sortOrder, [dirty+clientUpdatedAt]',
      transactions:
        'id, dirty, occurredOn, walletId, toWalletId, categoryId, [walletId+occurredOn], [dirty+clientUpdatedAt]',
      meta: 'key',
    });
    this.version(2)
      .stores({
        debts: 'id, dirty, direction, closedAt, archivedAt, [dirty+clientUpdatedAt]',
        budgets: 'id, dirty, categoryId, [dirty+clientUpdatedAt]',
        recurring_rules: 'id, dirty, startOn, archivedAt, [dirty+clientUpdatedAt]',
        transactions:
          'id, dirty, occurredOn, walletId, toWalletId, categoryId, debtId, recurringRuleId, [walletId+occurredOn], [dirty+clientUpdatedAt]',
      })
      .upgrade((tx) =>
        tx
          .table('transactions')
          .toCollection()
          .modify((t: Record<string, unknown>) => {
            if (t['debtId'] === undefined) t['debtId'] = null;
            if (t['recurringRuleId'] === undefined) t['recurringRuleId'] = null;
          }),
      );
    this.version(3).stores({
      shopping_items: 'id, dirty, purchasedAt, transactionId, [dirty+clientUpdatedAt]',
    });
    this.version(4)
      .stores({})
      .upgrade((tx) =>
        tx
          .table('wallets')
          .toCollection()
          .modify((w: Record<string, unknown>) => {
            if (w['goalMinor'] === undefined) w['goalMinor'] = null;
            if (w['goalOn'] === undefined) w['goalOn'] = null;
          }),
      );
    this.version(5)
      .stores({})
      .upgrade((tx) =>
        tx
          .table('settings')
          .toCollection()
          .modify((s: Record<string, unknown>) => {
            if (s['weather'] === undefined) s['weather'] = null;
          }),
      );
    // Прежняя версия отбросила при получении незнакомые колонки, но запомнила курсор и серверную версию строки: без сброса повтор
    // отсёкся бы как уже виденный. serverSeq = 0, а не null: «строка на сервере есть» — правка сначала сверится с сервером
    // (base_seq 0 → конфликт → слияние по группам полей, см. syncMerge.ts), а с null ушла бы целиком, как созданная здесь.
    // Кошельки (цель накопления), настройки (города погоды) и операции (debtId и recurringRuleId — их не знала самая первая версия
    // с облаком). Метка resync держит повтор, даже если вкладка со старым кодом успеет записать курсор поверх сброса.
    this.version(6)
      .stores({})
      .upgrade(async (tx) => {
        const tables = ['wallets', 'settings', 'transactions'] as const;
        await tx.table('meta').bulkDelete(tables.map((t) => cursorKey(t)));
        await tx.table('meta').bulkPut(tables.map((t) => ({ key: resyncKey(t), value: true })));
        for (const name of tables) {
          await tx
            .table(name)
            .toCollection()
            .modify((r: Record<string, unknown>) => {
              if (typeof r['serverSeq'] === 'number') r['serverSeq'] = 0;
            });
        }
      });
    // Проценты по долгам: тот же порядок, что в версии 6 (null старым долгам, повторное получение с serverSeq = 0).
    this.version(7)
      .stores({})
      .upgrade(async (tx) => {
        await tx.table('meta').bulkDelete([cursorKey('debts')]);
        await tx.table('meta').bulkPut([{ key: resyncKey('debts'), value: true }]);
        await tx
          .table('debts')
          .toCollection()
          .modify((d: Record<string, unknown>) => {
            if (d['interestMinor'] === undefined) d['interestMinor'] = null;
            if (d['interestRateBp'] === undefined) d['interestRateBp'] = null;
            if (d['termMonths'] === undefined) d['termMonths'] = null;
            if (typeof d['serverSeq'] === 'number') d['serverSeq'] = 0;
          });
      });
    // Объединение с составляющими: тот же порядок, что в версии 7. Прежняя версия получала долги, отбрасывая незнакомую колонку
    // merged_into_id, и без повторного получения первая же правка стёрла бы связь на сервере.
    this.version(8)
      .stores({})
      .upgrade(async (tx) => {
        await tx.table('meta').bulkDelete([cursorKey('debts')]);
        await tx.table('meta').bulkPut([{ key: resyncKey('debts'), value: true }]);
        await tx
          .table('debts')
          .toCollection()
          .modify((d: Record<string, unknown>) => {
            if (d['mergedIntoId'] === undefined) d['mergedIntoId'] = null;
            if (typeof d['serverSeq'] === 'number') d['serverSeq'] = 0;
          });
      });
    // Цели накопления (новая таблица), «обязательные» категории и категории долгов: тот же порядок, что в версии 8. Прежняя версия
    // получала категории и долги, отбрасывая незнакомые колонки essential и category, и без повторного получения первая же правка
    // стёрла бы их значения на сервере.
    this.version(9)
      .stores({ savings_goals: 'id, dirty, walletId, [dirty+clientUpdatedAt]' })
      .upgrade(async (tx) => {
        await tx.table('meta').bulkDelete([cursorKey('categories'), cursorKey('debts')]);
        await tx.table('meta').bulkPut([
          { key: resyncKey('categories'), value: true },
          { key: resyncKey('debts'), value: true },
        ]);
        await tx
          .table('categories')
          .toCollection()
          .modify((c: Record<string, unknown>) => {
            if (c['essential'] === undefined) c['essential'] = 0;
            if (typeof c['serverSeq'] === 'number') c['serverSeq'] = 0;
          });
        await tx
          .table('debts')
          .toCollection()
          .modify((d: Record<string, unknown>) => {
            if (d['category'] === undefined) d['category'] = '';
            if (typeof d['serverSeq'] === 'number') d['serverSeq'] = 0;
          });
      });
    // «Сумма в валюте» у операций (оплата картой в другой валюте): тот же порядок, что в версии 6. Прежняя версия получала операции,
    // отбрасывая незнакомые колонки, и без повторного получения первая же правка стёрла бы сумму в валюте на сервере.
    this.version(10)
      .stores({})
      .upgrade(async (tx) => {
        await tx.table('meta').bulkDelete([cursorKey('transactions')]);
        await tx.table('meta').bulkPut([{ key: resyncKey('transactions'), value: true }]);
        await tx
          .table('transactions')
          .toCollection()
          .modify((t: Record<string, unknown>) => {
            if (t['foreignCurrency'] === undefined) t['foreignCurrency'] = null;
            if (t['foreignAmountMinor'] === undefined) t['foreignAmountMinor'] = null;
            if (typeof t['serverSeq'] === 'number') t['serverSeq'] = 0;
          });
      });
    // «Ежедневные» категории и дневной лимит: тот же порядок, что в версии 9. Прежняя версия получала категории, отбрасывая незнакомые
    // колонки daily и daily_limit_minor, и без повторного получения первая же правка стёрла бы их значения на сервере.
    this.version(11)
      .stores({})
      .upgrade(async (tx) => {
        await tx.table('meta').bulkDelete([cursorKey('categories')]);
        await tx.table('meta').bulkPut([{ key: resyncKey('categories'), value: true }]);
        await tx
          .table('categories')
          .toCollection()
          .modify((c: Record<string, unknown>) => {
            if (c['daily'] === undefined) c['daily'] = 0;
            if (c['dailyLimitMinor'] === undefined) c['dailyLimitMinor'] = null;
            if (typeof c['serverSeq'] === 'number') c['serverSeq'] = 0;
          });
      });
    // Раскладка «Главной»: тот же порядок, что в версии 6. Прежняя версия получала настройки, отбрасывая незнакомую колонку home,
    // и без повторного получения первая же правка настроек стёрла бы раскладку на сервере.
    this.version(12)
      .stores({})
      .upgrade(async (tx) => {
        await tx.table('meta').bulkDelete([cursorKey('settings')]);
        await tx.table('meta').bulkPut([{ key: resyncKey('settings'), value: true }]);
        await tx
          .table('settings')
          .toCollection()
          .modify((s: Record<string, unknown>) => {
            if (s['home'] === undefined) s['home'] = null;
            if (typeof s['serverSeq'] === 'number') s['serverSeq'] = 0;
          });
      });
    // Кросс-валютное погашение долгов: сумма в валюте долга у операций и регулярных платежей, курс займа у долгов. Тот же порядок, что
    // в версии 6: прежняя версия получала эти таблицы, отбрасывая незнакомые колонки, и без повторного получения первая же правка
    // стёрла бы значения на сервере.
    this.version(13)
      .stores({})
      .upgrade(async (tx) => {
        const fill: Record<string, Record<string, null>> = {
          transactions: { debtAmountMinor: null },
          recurring_rules: { debtAmountMinor: null },
          debts: { loanFxRate: null, loanFxBase: null },
        };
        for (const [table, defaults] of Object.entries(fill)) {
          await tx.table('meta').bulkDelete([cursorKey(table as SyncTableName)]);
          await tx.table('meta').bulkPut([{ key: resyncKey(table as SyncTableName), value: true }]);
          await tx
            .table(table)
            .toCollection()
            .modify((row: Record<string, unknown>) => {
              for (const [k, v] of Object.entries(defaults)) if (row[k] === undefined) row[k] = v;
              if (typeof row['serverSeq'] === 'number') row['serverSeq'] = 0;
            });
        }
      });
  }

  /** Таблица синхронизируемой сущности по имени. */
  syncTable<T extends SyncTableName>(name: T): Table<LocalRow<EntityOf<T>>, string> {
    return this.table(name) as unknown as Table<LocalRow<EntityOf<T>>, string>;
  }

  /** Все таблицы с данными (без meta). */
  dataTables(): Table[] {
    return SYNC_TABLES.map((n) => this.table(n));
  }
}
