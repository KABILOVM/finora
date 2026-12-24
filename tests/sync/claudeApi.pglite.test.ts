// @vitest-environment node
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { summarizeMonth } from '@/db/queries';
import { computeBalances } from '@/domain/balances';
import { toWire } from '@/sync/tables';
import { makeCategory, makeTransaction, makeUserId, makeWallet } from './factories';
import { createPgliteServer, type PgliteServer } from './pglite';

let pg: PgliteServer;
beforeAll(async () => {
  pg = await createPgliteServer();
  await pg.db.query(
    `insert into public.exchange_rates (as_of, source, pivot, per_unit, fetched_at)
     values ('2026-12-01', 'nbt', 'TJS', '{"TJS":1,"USD":10}'::jsonb, now())`,
  );
}, 120_000);
afterAll(async () => pg.close());

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
let keys = 0;

/** Пользователь с двумя кошельками, категориями, операциями и ключом. */
async function setup(scope: 'read' | 'write' = 'write') {
  const user = makeUserId();
  await pg.addUser(user);
  const cash = makeWallet({ name: 'Наличные', openingBalanceMinor: 100_000 });
  const card = makeWallet({ name: 'Алиф' });
  const food = makeCategory({ name: 'Еда' });
  const salary = makeCategory({ name: 'Зарплата', kind: 'income' });
  const txs = [
    makeTransaction({ walletId: cash.id, categoryId: food.id, amountMinor: 2_550, baseAmountMinor: 2_550 }),
    makeTransaction({ kind: 'income', walletId: card.id, categoryId: salary.id, amountMinor: 500_000, baseAmountMinor: 500_000 }),
    makeTransaction({ kind: 'transfer', walletId: card.id, toWalletId: cash.id, amountMinor: 10_100, toAmountMinor: 10_000, baseAmountMinor: 100 }),
    makeTransaction({ walletId: cash.id, amountMinor: 700, baseAmountMinor: 700, fxSource: 'adjust' }),
    makeTransaction({ walletId: cash.id, amountMinor: 999, baseAmountMinor: 999, deletedAt: '2026-10-11T00:00:00.000Z' }),
  ];
  const t = pg.transportFor(user);
  await t.push('wallets', [toWire('wallets', cash), toWire('wallets', card)]);
  await t.push('categories', [toWire('categories', food), toWire('categories', salary)]);
  await t.push('transactions', txs.map((x) => toWire('transactions', x)));
  const key = `smk_test_${++keys}`;
  await pg.as({ role: 'authenticated', sub: user }, (tx) =>
    tx.query(`insert into public.api_keys (name, key_hash, scope) values ('Claude', $1, $2)`, [sha(key), scope]),
  );
  return { user, cash, card, food, salary, txs, hash: sha(key) };
}

/** Вызов функции так, как это делает Edge Function: роль service_role без пользователя. */
async function rpc<T = any>(fn: string, ...args: unknown[]): Promise<T> {
  const marks = args.map((_, i) => `$${i + 1}`).join(', ');
  return pg.as({ role: 'service_role', sub: null }, async (tx) => {
    const res = await tx.query<{ r: T }>(`select public.${fn}(${marks}) as r`, args);
    return res.rows[0]!.r;
  });
}
const add = (hash: string, ops: unknown[]) => rpc('api_add', hash, JSON.stringify(ops));
const op = (over: Record<string, unknown> = {}) => ({ request_id: 'r1', kind: 'expense', amount: 25.5, wallet: 'Наличные', category: 'Еда', date: '2026-12-20', ...over });
const count = async (user: string) =>
  Number((await pg.db.query<{ n: number }>('select count(*)::int as n from public.transactions where user_id = $1', [user])).rows[0]!.n);

describe('чтение по ключу', () => {
  it('остатки и итоги такие же, как считает приложение', async () => {
    const s = await setup('read');
    const ctx = await rpc('api_context', s.hash);
    const balances = computeBalances([s.cash, s.card], s.txs);
    expect(ctx.base_currency).toBe('TJS');
    expect(ctx.wallets.map((w: any) => [w.name, w.balance])).toEqual([
      ['Наличные', balances.get(s.cash.id)! / 100],
      ['Алиф', balances.get(s.card.id)! / 100],
    ]);
    const app = summarizeMonth(s.txs, '2026-10', 'TJS');
    const sum = await rpc('api_summary', s.hash, '2026-10-01', '2026-10-31');
    expect(sum.income).toBe(app.incomeMinor / 100);
    expect(sum.expense).toBe(app.expenseMinor / 100);
    expect(sum.by_month).toEqual([{ month: '2026-10', income: 5000, expense: 26.5 }]);
    expect(sum.by_category).toEqual([
      { category: 'Еда', expense: 25.5 },
      { category: 'Комиссии переводов', expense: 1 },
    ]);
  });

  it('список операций: без удалённых, с именами и порциями; чужих нет', async () => {
    const s = await setup('read');
    await setup('read');
    const page = await rpc('api_operations', s.hash, '2026-10-01', '2026-10-31', 2, 0);
    expect(page.total).toBe(4);
    expect(page.items).toHaveLength(2);
    const all = await rpc('api_operations', s.hash, null, null, 100, 0);
    expect(all.items.find((i: any) => i.kind === 'transfer')).toMatchObject({ wallet: 'Алиф', to_wallet: 'Наличные', amount: 101 });
  });
});

describe('добавление по ключу', () => {
  it('операция появляется у пользователя и доезжает синхронизацией', async () => {
    const s = await setup();
    const res = await add(s.hash, [op({ note: 'обед' })]);
    expect(res.results[0]).toMatchObject({ request_id: 'r1', created: true });
    const pulled = await pg.transportFor(s.user).pull('transactions', 0, 100);
    expect(pulled.find((r) => r['id'] === res.results[0].id)).toMatchObject({
      amount_minor: 2550, base_amount_minor: 2550, category_id: s.food.id, wallet_id: s.cash.id,
      note: 'обед', device_id: 'claude', base_currency: 'TJS', fx_rate: null,
    });
    expect(res.results[0].id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('повтор с тем же request_id не создаёт и не меняет', async () => {
    const s = await setup();
    const first = await add(s.hash, [op()]);
    const second = await add(s.hash, [op({ amount: 99 })]);
    expect(second.results[0]).toEqual({ request_id: 'r1', id: first.results[0].id, created: false });
    expect(await count(s.user)).toBe(s.txs.length + 1);
  });

  it('перевод между кошельками', async () => {
    const s = await setup();
    const res = await add(s.hash, [op({ kind: 'transfer', wallet: 'алиф', to_wallet: 'Наличные', category: undefined, amount: 10 })]);
    expect(res.results[0].created).toBe(true);
  });

  it.each([
    ['неизвестный кошелёк', { wallet: 'Нет такого' }, /Наличные/],
    ['неизвестная категория', { category: 'Нет такой' }, /Еда/],
    ['категория другого вида', { category: 'Зарплата' }, /категори/i],
    ['нулевая сумма', { amount: 0 }, /сумм/i],
    ['лишние копейки', { amount: 1.005 }, /сумм/i],
    ['огромная сумма', { amount: 1e30 }, /сумм/i],
    ['плохая дата', { date: '2026-13-40' }, /дат/i],
    ['без request_id', { request_id: '' }, /request_id/],
    ['неизвестный вид', { kind: 'gift' }, /kind/],
  ])('%s: отказ, и из пачки не записано ничего', async (_name, over, message) => {
    const s = await setup();
    await expect(add(s.hash, [op(), op({ request_id: 'r2', ...over })])).rejects.toThrow(message);
    expect(await count(s.user)).toBe(s.txs.length);
  });

  it('другая валюта: по курсу; без курса — отказ', async () => {
    const s = await setup();
    const usd = makeWallet({ name: 'Доллары', currency: 'USD' });
    const eur = makeWallet({ name: 'Евро', currency: 'EUR' });
    await pg.transportFor(s.user).push('wallets', [toWire('wallets', usd), toWire('wallets', eur)]);
    const res = await add(s.hash, [op({ wallet: 'Доллары', amount: 3 })]);
    const row = (await pg.adminRows('transactions')).find((r) => r['id'] === res.results[0].id)!;
    expect(row).toMatchObject({ amount_minor: 300, base_amount_minor: 3000, fx_rate: 10, fx_source: 'server' });
    await expect(add(s.hash, [op({ request_id: 'r2', wallet: 'Евро' })])).rejects.toThrow(/курс/i);
  });
});

describe('ключи и права', () => {
  it('ключ только для чтения не пишет; отозванный и неизвестный не работают', async () => {
    const s = await setup('read');
    await expect(add(s.hash, [op()])).rejects.toThrow(/только для чтения/);
    await pg.as({ role: 'authenticated', sub: s.user }, (tx) => tx.query('update public.api_keys set revoked_at = now() where key_hash = $1', [s.hash]));
    await expect(rpc('api_context', s.hash)).rejects.toMatchObject({ code: '28000' });
    await expect(rpc('api_context', sha('nope'))).rejects.toMatchObject({ code: '28000' });
  });

  it('чужие ключи не видны и не меняются, доступ у ключа нельзя расширить', async () => {
    const a = await setup('read');
    const b = await setup('read');
    const seen = await pg.as({ role: 'authenticated', sub: b.user }, (tx) => tx.query('select key_hash from public.api_keys'));
    expect(seen.rows).toEqual([{ key_hash: b.hash }]);
    await expect(
      pg.as({ role: 'authenticated', sub: a.user }, (tx) => tx.query(`update public.api_keys set scope = 'write'`)),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      pg.as({ role: 'authenticated', sub: a.user }, (tx) =>
        tx.query(`insert into public.api_keys (user_id, name, key_hash, scope) values ($1, 'x', $2, 'read')`, [b.user, sha('z')]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('функции api_* недоступны из приложения и без входа', async () => {
    const s = await setup();
    for (const role of ['anon', 'authenticated'] as const) {
      await expect(pg.as({ role, sub: s.user }, (tx) => tx.query('select public.api_context($1)', [s.hash]))).rejects.toMatchObject({ code: '42501' });
    }
  });
});
