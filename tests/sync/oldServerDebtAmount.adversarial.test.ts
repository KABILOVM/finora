// @vitest-environment node
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSeeded } from '@/db';
import { createSupabaseTransport } from '@/sync/supabaseTransport';
import { makeUserId } from './factories';
import { openDevice, type Device } from './engineHarness';
import { createPgliteServer, type PgliteServer } from './pglite';
import { createPostgrestEmulator, makeJwt, type PostgrestEmulator } from './postgrestEmulator';

/**
 * Новое приложение (кросс-валютные долги) против облака, где раздел 22 схемы ещё не выполнен: у transactions и recurring_rules нет
 * колонки debt_amount_minor, у debts — loan_fx_rate и loan_fx_base. Обычные записи едут как раньше, а платёж с настоящей суммой в
 * валюте долга и долг с курсом займа ждут на устройстве, не теряются и не уходят в карантин. После schema.sql они доезжают целиком,
 * в том числе на второе устройство.
 */
let pg: PgliteServer;
let emu: PostgrestEmulator;
beforeAll(async () => {
  pg = await createPgliteServer();
  await pg.db.exec('alter table public.transactions drop column debt_amount_minor');
  await pg.db.exec('alter table public.recurring_rules drop column debt_amount_minor');
  await pg.db.exec('alter table public.debts drop column loan_fx_rate');
  await pg.db.exec('alter table public.debts drop column loan_fx_base');
  emu = createPostgrestEmulator(pg);
}, 120_000);
afterAll(async () => {
  await pg.close();
});

async function device(userId: string, deviceId: string): Promise<Device> {
  const client = createClient(emu.url, makeJwt({ role: 'anon' }), {
    global: { fetch: emu.fetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    accessToken: async () => makeJwt({ sub: userId }),
  });
  return openDevice(null, deviceId, { userId, transport: createSupabaseTransport(client), seed: true });
}

describe('новое приложение, а в облаке нет колонок раздела 22', () => {
  it('обычные записи доезжают, кросс-валютные ждут схему; после schema.sql доезжают целиком и на второе устройство', async () => {
    const u = makeUserId();
    const a = await device(u, 'dev-a');
    await ensureSeeded(a.store);
    const cash = (await a.store.db.wallets.toArray()).find((w) => w.name === 'Наличные')!;
    const debt = await a.store.debts.create({ direction: 'borrowed', counterparty: 'Али', principalMinor: 10_000, currency: 'USD', openedOn: '2026-10-01' });
    const rated = await a.store.debts.create({ direction: 'borrowed', counterparty: 'Бахтиёр', principalMinor: 20_000, currency: 'USD', openedOn: '2026-10-02', loanFxRate: 11, loanFxBase: 'TJS' });
    const plain = await a.store.transactions.create({ kind: 'expense', walletId: cash.id, amountMinor: 1200, occurredOn: '2026-10-20', note: 'плов' });
    const pay = await a.store.transactions.create({ kind: 'expense', walletId: cash.id, amountMinor: 115_000, occurredOn: '2026-10-21', debtId: debt.id, debtAmountMinor: 10_000 });
    const rule = await a.store.recurring.create({ kind: 'expense', walletId: cash.id, amountMinor: 115_000, debtAmountMinor: 10_000, debtId: debt.id, frequency: 'monthly', startOn: '2026-11-01' });
    await a.engine.syncNow();
    await a.engine.syncNow();

    const ids = async (table: 'transactions' | 'debts' | 'recurring_rules') => (await pg.adminRows(table)).map((r) => r['id']);
    expect(await ids('transactions')).toContain(plain.id);
    expect(await ids('transactions')).not.toContain(pay.id);
    expect(await ids('debts')).toContain(debt.id);
    expect(await ids('debts')).not.toContain(rated.id);
    expect(await ids('recurring_rules')).not.toContain(rule.id);
    expect(await a.store.db.transactions.get(pay.id)).toMatchObject({ debtAmountMinor: 10_000, dirty: 1 }); // на устройстве цел
    expect(await a.store.db.debts.get(rated.id)).toMatchObject({ loanFxRate: 11, loanFxBase: 'TJS', dirty: 1 });
    expect(a.engine.getStatus().quarantined).toBe(0);
    expect(a.engine.getStatus()).toMatchObject({ phase: 'error', lastError: expect.stringMatching(/schema\.sql.*раздел 22/) });

    // облако обновили (schema.sql выполнен заново): значения доезжают целиком
    await pg.applySchema();
    emu.reloadSchema();
    for (let i = 0; i < 4; i++) await a.engine.syncNow();
    expect(a.engine.getStatus()).toMatchObject({ pending: 0, quarantined: 0, phase: 'idle' });
    const tx = await pg.adminRows('transactions');
    expect(tx.find((r) => r['id'] === pay.id)).toMatchObject({ debt_amount_minor: 10_000 });
    expect(tx.find((r) => r['id'] === plain.id)).toMatchObject({ debt_amount_minor: null });
    expect((await pg.adminRows('debts')).find((r) => r['id'] === rated.id)).toMatchObject({ loan_fx_base: 'TJS' });
    expect((await pg.adminRows('recurring_rules')).find((r) => r['id'] === rule.id)).toMatchObject({ debt_amount_minor: 10_000 });

    const b = await device(u, 'dev-b');
    for (let i = 0; i < 3; i++) {
      await b.engine.syncNow();
      await a.engine.syncNow();
    }
    expect(await b.store.db.transactions.get(pay.id)).toMatchObject({ debtAmountMinor: 10_000 });
    expect(await b.store.db.debts.get(rated.id)).toMatchObject({ loanFxRate: 11, loanFxBase: 'TJS' });
    expect(await b.store.db.recurring_rules.get(rule.id)).toMatchObject({ debtAmountMinor: 10_000 });
  }, 90_000);
});
