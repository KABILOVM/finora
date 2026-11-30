import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { exportBackup, importBackup, ValidationError } from '@/db';
import { computeBalances } from '@/domain/balances';
import { computeDebtState } from '@/domain/debts';
import { basics, makeStore } from './helpers';

/**
 * Сумма в валюте долга (debtAmountMinor): платёж в USD-долг с сомони-кошелька хранит и списание (amountMinor, в валюте кошелька),
 * и сколько долларов он погасил. Остаток кошелька считается по первому, остаток долга — по второму.
 */

const day = '2026-10-05';
const usdDebt = { direction: 'borrowed', counterparty: 'Али', principalMinor: 10_000, currency: 'USD', openedOn: '2026-10-01' } as const;

async function setup() {
  const store = await makeStore();
  const b = await basics(store);
  const debt = await store.debts.create(usdDebt);
  const pay = (over: Record<string, unknown> = {}) =>
    store.transactions.create({ kind: 'expense', walletId: b.cash.id, amountMinor: 115_000, occurredOn: day, debtId: debt.id, debtAmountMinor: 10_000, ...over } as never);
  return { store, debt, pay, ...b };
}

describe('сумма в валюте долга: запись', () => {
  it('creates a cross-currency payment with debtAmountMinor; wallet and debt are counted in their own currencies', async () => {
    const { store, cash, debt, pay } = await setup();
    const t = await pay();
    expect(t).toMatchObject({ amountMinor: 115_000, debtAmountMinor: 10_000, debtId: debt.id, baseAmountMinor: 115_000 });
    const balances = computeBalances(await store.db.wallets.toArray(), await store.db.transactions.toArray());
    expect(balances.get(cash.id)).toBe(100_000 - 115_000);
    const state = computeDebtState(debt, await store.db.transactions.toArray(), await store.db.wallets.toArray());
    expect(state).toMatchObject({ paidMinor: 10_000, remainingMinor: 0, issues: [] });
  });

  it('operation without the field stores null, not undefined', async () => {
    const { store, cash } = await setup();
    const t = await store.transactions.create({ kind: 'expense', walletId: cash.id, amountMinor: 100, occurredOn: day });
    expect(t.debtAmountMinor).toBeNull();
  });

  it('rejects a different-currency wallet without debtAmountMinor', async () => {
    const { store, pay } = await setup();
    await expect(pay({ debtAmountMinor: undefined })).rejects.toThrow(/не совпадает с валютой долга.*укажите сумму в валюте долга/);
    expect(await store.db.transactions.count()).toBe(0);
  });

  it('rejects debtAmountMinor when the wallet currency equals the debt currency', async () => {
    const { store, usd, pay } = await setup();
    await expect(pay({ walletId: usd.id, amountMinor: 10_000, fx: { rate: 11, source: 'manual' } })).rejects.toThrow(/сумма в валюте долга не нужна/i);
    expect(await store.db.transactions.count()).toBe(0);
  });

  it.each([
    ['0', 0],
    ['отрицательная', -5],
    ['дробная', 1.5],
    ['больше 1e15', 1_000_000_000_000_001],
  ])('rejects an invalid debtAmountMinor: %s', async (_n, bad) => {
    const { pay } = await setup();
    await expect(pay({ debtAmountMinor: bad })).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects debtAmountMinor without a debt and on a transfer', async () => {
    const { store, cash, usd } = await setup();
    await expect(store.transactions.create({ kind: 'expense', walletId: cash.id, amountMinor: 100, occurredOn: day, debtAmountMinor: 10 })).rejects.toThrow(/только у операции по долгу/);
    await expect(
      store.transactions.create({ kind: 'transfer', walletId: cash.id, toWalletId: usd.id, amountMinor: 100, toAmountMinor: 10, occurredOn: day, debtAmountMinor: 10 }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('сумма в валюте долга: правка', () => {
  it('update of debtAmountMinor itself is saved and marks the money group', async () => {
    const { store, pay } = await setup();
    const t = await pay();
    const u = await store.transactions.update(t.id, { debtAmountMinor: 9_000 });
    expect(u).toMatchObject({ debtAmountMinor: 9_000 });
    expect(u.dirtyGroups).toContain('money');
  });

  it('moving a cross-currency payment to a same-currency wallet clears debtAmountMinor', async () => {
    const { store, usd, pay } = await setup();
    const t = await pay();
    const moved = await store.transactions.update(t.id, { walletId: usd.id, fx: { rate: 11, source: 'manual' } });
    expect(moved).toMatchObject({ walletId: usd.id, debtAmountMinor: null });
  });

  it('moving a same-currency payment to a foreign wallet without debtAmountMinor throws', async () => {
    const { store, cash, usd, debt } = await setup();
    const t = await store.transactions.create({ kind: 'expense', walletId: usd.id, amountMinor: 10_000, occurredOn: day, debtId: debt.id, fx: { rate: 11, source: 'manual' } });
    await expect(store.transactions.update(t.id, { walletId: cash.id })).rejects.toThrow(/укажите сумму в валюте долга/);
    expect((await store.transactions.update(t.id, { walletId: cash.id, debtAmountMinor: 10_000 })).debtAmountMinor).toBe(10_000);
  });

  it('unlinking the debt clears debtAmountMinor', async () => {
    const { store, pay } = await setup();
    const t = await pay();
    expect(await store.transactions.update(t.id, { debtId: null })).toMatchObject({ debtId: null, debtAmountMinor: null });
  });

  it('delete debt keeping operations clears debtAmountMinor, undo restores it', async () => {
    const { store, debt, pay } = await setup();
    const t = await pay();
    const deletion = await store.debts.softDelete(debt.id, 'keep-operations');
    expect(await store.db.transactions.get(t.id)).toMatchObject({ debtId: null, debtAmountMinor: null });
    await store.debts.undoDelete(deletion);
    expect(await store.db.transactions.get(t.id)).toMatchObject({ debtId: debt.id, debtAmountMinor: 10_000 });
  });
});

describe('курс займа у долга', () => {
  it('saved together with its base currency; absent by default', async () => {
    const store = await makeStore();
    await basics(store);
    expect(await store.debts.create(usdDebt)).toMatchObject({ loanFxRate: null, loanFxBase: null });
    const d = await store.debts.create({ ...usdDebt, loanFxRate: 11, loanFxBase: 'TJS' });
    expect(d).toMatchObject({ loanFxRate: 11, loanFxBase: 'TJS' });
    expect(await store.debts.update(d.id, { loanFxRate: 11.5 })).toMatchObject({ loanFxRate: 11.5, loanFxBase: 'TJS' });
    expect(await store.debts.update(d.id, { loanFxRate: null, loanFxBase: null })).toMatchObject({ loanFxRate: null, loanFxBase: null });
  });

  it.each([
    ['курс без валюты', { loanFxRate: 11 }],
    ['валюта без курса', { loanFxBase: 'TJS' }],
    ['курс 0', { loanFxRate: 0, loanFxBase: 'TJS' }],
    ['курс отрицательный', { loanFxRate: -1, loanFxBase: 'TJS' }],
    ['курс NaN', { loanFxRate: Number.NaN, loanFxBase: 'TJS' }],
    ['валюта строчными', { loanFxRate: 11, loanFxBase: 'tjs' }],
  ])('rejects: %s', async (_n, bad) => {
    const store = await makeStore();
    await basics(store);
    await expect(store.debts.create({ ...usdDebt, ...bad } as never)).rejects.toBeInstanceOf(ValidationError);
  });

  it('removing only the base currency from a debt that has a rate is rejected', async () => {
    const store = await makeStore();
    await basics(store);
    const d = await store.debts.create({ ...usdDebt, loanFxRate: 11, loanFxBase: 'TJS' });
    await expect(store.debts.update(d.id, { loanFxBase: null })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('регулярный платёж с суммой в валюте долга', () => {
  const rule = { kind: 'expense', amountMinor: 115_000, debtAmountMinor: 10_000, frequency: 'monthly', startOn: day } as const;

  it('is saved for a wallet in another currency', async () => {
    const { store, cash, debt } = await setup();
    expect(await store.recurring.create({ ...rule, walletId: cash.id, debtId: debt.id })).toMatchObject({ amountMinor: 115_000, debtAmountMinor: 10_000 });
  });

  it('needs a debt and a wallet in a currency other than the debt', async () => {
    const { store, cash, usd, debt } = await setup();
    await expect(store.recurring.create({ ...rule, walletId: cash.id })).rejects.toThrow(/только у операции по долгу/);
    await expect(store.recurring.create({ ...rule, walletId: usd.id, debtId: debt.id })).rejects.toThrow(/сумма в валюте долга не нужна/i);
    await expect(store.recurring.create({ ...rule, walletId: cash.id, debtId: debt.id, debtAmountMinor: undefined })).rejects.toThrow(/укажите сумму в валюте долга/);
  });
});

describe('резервная копия', () => {
  it('round-trips debtAmountMinor, loan rate and rule amount; old copies (no fields) load as null', async () => {
    const { store, cash, debt, pay } = await setup();
    await store.debts.update(debt.id, { loanFxRate: 11, loanFxBase: 'TJS' });
    const t = await pay();
    const r = await store.recurring.create({ kind: 'expense', walletId: cash.id, amountMinor: 115_000, debtAmountMinor: 10_000, debtId: debt.id, frequency: 'monthly', startOn: day });
    const file = await exportBackup(store);
    expect(file.transactions.find((x) => x.id === t.id)).toMatchObject({ debtAmountMinor: 10_000 });

    const other = await makeStore({ factory: new IDBFactory() });
    await importBackup(other, JSON.parse(JSON.stringify(file)));
    expect(await other.db.transactions.get(t.id)).toMatchObject({ debtAmountMinor: 10_000 });
    expect(await other.db.debts.get(debt.id)).toMatchObject({ loanFxRate: 11, loanFxBase: 'TJS' });
    expect(await other.db.recurring_rules.get(r.id)).toMatchObject({ debtAmountMinor: 10_000 });

    const old = JSON.parse(JSON.stringify(file)) as { transactions: Record<string, unknown>[]; debts: Record<string, unknown>[]; recurringRules: Record<string, unknown>[] };
    for (const row of old.transactions) delete row['debtAmountMinor'];
    for (const row of old.debts) {
      delete row['loanFxRate'];
      delete row['loanFxBase'];
    }
    for (const row of old.recurringRules) delete row['debtAmountMinor'];
    const third = await makeStore({ factory: new IDBFactory() });
    // старая копия не знала сумм в валюте долга: платёж в чужой валюте без неё — порча файла
    await expect(importBackup(third, old as never)).rejects.toThrow(/не совпадает с валютой долга/);
  });

  it('a cross-currency payment with debtAmountMinor survives export and import', async () => {
    const { store, debt, pay } = await setup();
    await pay();
    const file = JSON.parse(JSON.stringify(await exportBackup(store))) as { transactions: Record<string, unknown>[] };
    const other = await makeStore({ factory: new IDBFactory() });
    await importBackup(other, file as never);
    expect(await other.db.transactions.where('debtId').equals(debt.id).count()).toBe(1);
  });
});

describe('регулярный платёж: смена кошелька', () => {
  it('перенос плана в валюте долга на кошелёк в валюте долга убирает сумму в валюте долга', async () => {
    const { store, cash, usd, debt } = await setup();
    const r = await store.recurring.create({ kind: 'expense', walletId: cash.id, amountMinor: 115_000, debtAmountMinor: 10_000, debtId: debt.id, frequency: 'monthly', startOn: day });
    const moved = await store.recurring.update(r.id, { walletId: usd.id, amountMinor: 10_000 });
    expect(moved).toMatchObject({ walletId: usd.id, amountMinor: 10_000, debtAmountMinor: null });
  });

  it('но если кошелёк не менялся, лишняя сумма в валюте долга — ошибка, а не молчаливое стирание', async () => {
    const { store, usd, debt } = await setup();
    const r = await store.recurring.create({ kind: 'expense', walletId: usd.id, amountMinor: 10_000, debtId: debt.id, frequency: 'monthly', startOn: day });
    await expect(store.recurring.update(r.id, { debtAmountMinor: 10_000 })).rejects.toThrow(/сумма в валюте долга не нужна/i);
  });
});

/**
 * Итоговое ревью: «сумма в валюте долга исчезает» не должна оставлять в операции или плане число из чужой валюты.
 * Когда кошелёк меняют на кошелёк в валюте долга, сумма в валюте долга становится суммой самой операции/плана.
 */
describe('смена кошелька на кошелёк в валюте долга (итоговое ревью)', () => {
  it('операция: без своей суммы в правке сумма в валюте долга становится суммой операции, а не прежнее списание в сомони', async () => {
    const { store, usd, debt, pay } = await setup();
    const t = await pay(); // 115 000 дирамов = 10 000 центов
    const moved = await store.transactions.update(t.id, { walletId: usd.id, fx: { rate: 11, source: 'manual' } });
    expect(moved).toMatchObject({ walletId: usd.id, amountMinor: 10_000, debtAmountMinor: null });
    const state = computeDebtState(debt, await store.db.transactions.toArray(), await store.db.wallets.toArray());
    expect(state).toMatchObject({ paidMinor: 10_000, remainingMinor: 0, issues: [] });
  });

  it('операция: сумма, переданная в той же правке, остаётся как есть', async () => {
    const { store, usd, pay } = await setup();
    const t = await pay();
    const moved = await store.transactions.update(t.id, { walletId: usd.id, amountMinor: 9_000, fx: { rate: 11, source: 'manual' } });
    expect(moved).toMatchObject({ walletId: usd.id, amountMinor: 9_000, debtAmountMinor: null });
  });

  it('план: перенос на кошелёк в валюте долга без правки суммы — сумма плана становится суммой в валюте долга', async () => {
    const { store, cash, usd, debt } = await setup();
    const r = await store.recurring.create({ kind: 'expense', walletId: cash.id, amountMinor: 115_000, debtAmountMinor: 10_000, debtId: debt.id, frequency: 'monthly', startOn: day });
    const moved = await store.recurring.update(r.id, { walletId: usd.id });
    expect(moved).toMatchObject({ walletId: usd.id, amountMinor: 10_000, debtAmountMinor: null });
  });

  it('план: смена долга на долг в другой валюте не оставляет прежнюю сумму в валюте долга (она не доллары)', async () => {
    const { store, cash, debt } = await setup();
    const r = await store.recurring.create({ kind: 'expense', walletId: cash.id, amountMinor: 115_000, debtAmountMinor: 10_000, debtId: debt.id, frequency: 'monthly', startOn: day });
    const eur = await store.debts.create({ direction: 'borrowed', counterparty: 'Ева', principalMinor: 50_000, currency: 'EUR', openedOn: '2026-10-01' });
    await expect(store.recurring.update(r.id, { debtId: eur.id })).rejects.toThrow(/укажите сумму в валюте долга/);
    const tjs = await store.debts.create({ direction: 'borrowed', counterparty: 'Бек', principalMinor: 500_000, currency: 'TJS', openedOn: '2026-10-01' });
    expect(await store.recurring.update(r.id, { debtId: tjs.id })).toMatchObject({ debtId: tjs.id, amountMinor: 115_000, debtAmountMinor: null });
  });

  it('план: смена долга на другой долг в той же валюте сумму в валюте долга оставляет', async () => {
    const { store, cash, debt } = await setup();
    const r = await store.recurring.create({ kind: 'expense', walletId: cash.id, amountMinor: 115_000, debtAmountMinor: 10_000, debtId: debt.id, frequency: 'monthly', startOn: day });
    const other = await store.debts.create({ direction: 'borrowed', counterparty: 'Дилшод', principalMinor: 20_000, currency: 'USD', openedOn: '2026-10-01' });
    expect(await store.recurring.update(r.id, { debtId: other.id })).toMatchObject({ debtId: other.id, amountMinor: 115_000, debtAmountMinor: 10_000 });
  });

  it('отмена удаления долга: если кошелёк операции с тех пор сменили на кошелёк в валюте долга, сумма в валюте долга не возвращается', async () => {
    const { store, usd, debt, pay } = await setup();
    const t = await pay();
    const deletion = await store.debts.softDelete(debt.id, 'keep-operations');
    await store.transactions.update(t.id, { walletId: usd.id, amountMinor: 10_000, fx: { rate: 11, source: 'manual' } });
    await store.debts.undoDelete(deletion);
    expect(await store.db.transactions.get(t.id)).toMatchObject({ debtId: debt.id, walletId: usd.id, amountMinor: 10_000, debtAmountMinor: null });
  });
});

describe('резервная копия: сумма в валюте долга при совпадающих валютах (итоговое ревью)', () => {
  it('копия с такой операцией и таким планом загружается, лишняя сумма в валюте долга снимается (как её и так не учитывает остаток долга)', async () => {
    const { store, cash, usd, debt, pay } = await setup();
    const t = await pay();
    const r = await store.recurring.create({ kind: 'expense', walletId: cash.id, amountMinor: 115_000, debtAmountMinor: 10_000, debtId: debt.id, frequency: 'monthly', startOn: day });
    const file = JSON.parse(JSON.stringify(await exportBackup(store))) as { transactions: Record<string, unknown>[]; recurringRules: Record<string, unknown>[] };
    // состояние, которое оставляет старое приложение, пока человек «чинит» кошелёк платежа: кошелёк в валюте долга, лишняя сумма осталась
    for (const row of file.transactions) if (row['id'] === t.id) row['walletId'] = usd.id;
    for (const row of file.recurringRules) if (row['id'] === r.id) row['walletId'] = usd.id;
    const other = await makeStore({ factory: new IDBFactory() });
    await importBackup(other, file as never);
    expect(await other.db.transactions.get(t.id)).toMatchObject({ walletId: usd.id, amountMinor: 115_000, debtAmountMinor: null });
    expect(await other.db.recurring_rules.get(r.id)).toMatchObject({ walletId: usd.id, debtAmountMinor: null });
  });
});
