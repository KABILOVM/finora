import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findByRole, screen, user, waitFor } from '@/components/testUtils';
import type { Store } from '@/db';
import { computeBalances } from '@/domain/balances';
import { computeDebtState } from '@/domain/debts';
import { chip, LocationProbe, opsDeps, pinToday, showApp, storeOf, table, unpinToday, type OpsDeps } from '@/features/transactions/__fixtures__/opsKit';
import PersonDebtsPage from './PersonDebtsPage';

beforeEach(pinToday);
afterEach(() => {
  unpinToday();
  vi.restoreAllMocks();
});

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const person = `/debts/people/${encodeURIComponent('саид')}`;
const button = (name: string | RegExp) => screen.getByRole('button', { name });

/** Саид должен мне $100, я должен Саиду 1 000 с.; кошельки «Наличные» (TJS) и «Доллары» (USD); курс 1 $ = 10,9 с. */
async function openPerson(extra?: (s: Store) => Promise<unknown>): Promise<OpsDeps> {
  const td = opsDeps([table()], {
    setup: async (s) => {
      await s.wallets.create({ name: 'Доллары', currency: 'USD', kind: 'cash', openingBalanceMinor: 100_000, color: '#2563eb', icon: '💲' });
      await s.debts.create({ direction: 'lent', counterparty: 'Саид', principalMinor: 10_000, currency: 'USD', openedOn: '2026-10-01' });
      await s.debts.create({ direction: 'borrowed', counterparty: 'Саид', principalMinor: 100_000, currency: 'TJS', openedOn: '2026-10-02' });
      await extra?.(s);
    },
  });
  await showApp(
    <>
      <Routes>
        <Route path="/debts/people/:key" element={<PersonDebtsPage />} />
        <Route path="*" element={<p>Другая страница</p>} />
      </Routes>
      <LocationProbe />
    </>,
    td,
    person,
  );
  await findByRole('heading', { name: 'Саид', level: 1 });
  await waitFor(() => expect(screen.queryByText('Загрузка…')).toBeNull());
  return td;
}
const remainingOf = async (td: OpsDeps, id: string) => {
  const s = storeOf(td);
  return computeDebtState((await s.db.debts.get(id))!, await s.db.transactions.toArray(), await s.db.wallets.toArray()).remainingMinor;
};
const debtOf = async (td: OpsDeps, dir: 'lent' | 'borrowed') => (await storeOf(td).db.debts.toArray()).find((d) => d.direction === dir)!;

describe('взаимозачёт в разных валютах на странице человека', () => {
  it('кнопка пары валют; в окне видно, что станет с каждым долгом по курсу; зачёт записывается, деньги на кошельке не меняются', async () => {
    const td = await openPerson();
    const cash = (await storeOf(td).db.wallets.toArray()).find((w) => w.name === 'Наличные')!;
    const before = computeBalances(await storeOf(td).db.wallets.toArray(), await storeOf(td).db.transactions.toArray()).get(cash.id);
    await user.click(button(/^Зачесть \$ ↔ с\./));
    await findByRole('dialog', { name: 'Взаимозачёт в разных валютах' });
    await user.click(chip('Кошелёк', 'Наличные'));
    // 100 $ × 10,9 = 1 090 с. > 1 000 с.: закрывается долг в сомони, долг в долларах уменьшается на 1 000 ÷ 10,9 = 91,74 $
    const preview = await waitFor(() => document.querySelector('[data-testid="cross-netting-preview"]')!);
    expect(norm(preview.textContent)).toMatch(/100\s\$\s→\sстанет\s8,26\s\$/);
    expect(norm(preview.textContent)).toMatch(/1\s000\sс\.\s→\sстанет\s0\sс\./);
    await user.click(button('Записать зачёт'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Взаимозачёт в разных валютах' })).toBeNull());
    expect(await remainingOf(td, (await debtOf(td, 'lent')).id)).toBe(826);
    expect(await remainingOf(td, (await debtOf(td, 'borrowed')).id)).toBe(0);
    const after = computeBalances(await storeOf(td).db.wallets.toArray(), await storeOf(td).db.transactions.toArray()).get(cash.id);
    expect(after).toBe(before);
  });

  it('правка курса пересчитывает шаг зачёта', async () => {
    const td = await openPerson();
    await user.click(button(/^Зачесть \$ ↔ с\./));
    await findByRole('dialog', { name: 'Взаимозачёт в разных валютах' });
    await user.click(chip('Кошелёк', 'Наличные'));
    const rate = await waitFor(() => screen.getByRole('textbox', { name: /^Курс: сколько с\. за 1 \$/ }) as HTMLInputElement);
    await user.clear(rate);
    await user.type(rate, '10');
    // 100 $ × 10 = 1 000 с.: оба долга закрываются целиком
    await waitFor(() => expect(norm(document.querySelector('[data-testid="cross-netting-preview"]')!.textContent)).toMatch(/100\s\$\s→\sстанет\s0\s\$/));
    await user.click(button('Записать зачёт'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Взаимозачёт в разных валютах' })).toBeNull());
    expect(await remainingOf(td, (await debtOf(td, 'lent')).id)).toBe(0);
    expect(await remainingOf(td, (await debtOf(td, 'borrowed')).id)).toBe(0);
  });

  it('у человека долги только в одной валюте: кнопки «Зачесть … ↔ …» нет', async () => {
    const td = opsDeps([table()], {
      setup: async (s) => {
        await s.debts.create({ direction: 'lent', counterparty: 'Саид', principalMinor: 10_000, currency: 'TJS', openedOn: '2026-10-01' });
        await s.debts.create({ direction: 'borrowed', counterparty: 'Саид', principalMinor: 5_000, currency: 'TJS', openedOn: '2026-10-02' });
      },
    });
    await showApp(<Routes><Route path="/debts/people/:key" element={<PersonDebtsPage />} /></Routes>, td, person);
    await findByRole('heading', { name: 'Саид', level: 1 });
    await waitFor(() => expect(screen.queryByText('Загрузка…')).toBeNull());
    expect(screen.queryByRole('button', { name: /↔/ })).toBeNull();
  });
});
