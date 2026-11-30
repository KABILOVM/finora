import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chooseMenuAction, findByRole, screen, user, waitFor } from '@/components/testUtils';
import {
  chip,
  LocationProbe,
  opsDeps,
  pinToday,
  showApp,
  storeOf,
  table,
  tapAmount,
  unpinToday,
} from '@/features/transactions/__fixtures__/opsKit';
import DebtDetailPage from './DebtDetailPage';

beforeEach(pinToday);
afterEach(() => {
  unpinToday();
  vi.restoreAllMocks();
});

const DEBT_ID = '0d6c0d3e-5a3b-4f43-9c59-7b4b0d3a3333';
const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const button = (name: string | RegExp) => screen.getByRole('button', { name });

/** Страница долга «я должен банку $300» без операций («на бумаге»); кошелёк «Наличные» (TJS), курс 1 $ = 10,9 с. */
async function showUsdDebt() {
  const td = opsDeps([table()], {
    setup: async (s) => {
      await s.debts.create({ direction: 'borrowed', counterparty: 'Банк', principalMinor: 30_000, currency: 'USD', openedOn: '2026-10-01' }, { id: DEBT_ID });
    },
  });
  await showApp(
    <>
      <Routes>
        <Route path="/debts/:id" element={<DebtDetailPage />} />
        <Route path="*" element={<p>Другая страница</p>} />
      </Routes>
      <LocationProbe />
    </>,
    td,
    `/debts/${DEBT_ID}`,
  );
  await waitFor(() => expect(screen.queryByText('Загрузка…')).toBeNull());
  return td;
}

describe('«Платить частями» долга в долларах с сомони-кошелька', () => {
  it('сумма в месяц — в $, под ней оценка списания по курсу; план хранит $ и оценку; карточка плана показывает $', async () => {
    const td = await showUsdDebt();
    await chooseMenuAction('Платить частями');
    await findByRole('dialog', { name: 'Платить частями' });
    await user.click(chip('Кошелёк', 'Наличные'));
    await tapAmount('100');
    const note = await waitFor(() => document.querySelector('[data-testid="parts-cross-note"]')!);
    expect(norm(note.textContent)).toContain('по курсу на дату каждого платежа');
    expect(norm(note.textContent)).toMatch(/≈\s?1\s?090\s?с\./);
    await user.click(button('Создать платежи'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Платить частями' })).toBeNull());
    const [rule] = await storeOf(td).db.recurring_rules.toArray();
    expect(rule).toMatchObject({ kind: 'expense', amountMinor: 109_000, debtAmountMinor: 10_000, debtId: DEBT_ID });
    const card = await waitFor(() => document.querySelector('[data-testid="debt-plan"]')!);
    expect(norm(card.textContent)).toMatch(/100\s\$/);
    expect(norm(card.textContent)).not.toMatch(/1\s?090/);
  });

  it('курса нет совсем: можно ввести его, оценка считается по нему', async () => {
    const td = opsDeps([], {
      setup: async (s) => {
        await s.debts.create({ direction: 'borrowed', counterparty: 'Банк', principalMinor: 30_000, currency: 'USD', openedOn: '2026-10-01' }, { id: DEBT_ID });
      },
    });
    await showApp(
      <Routes>
        <Route path="/debts/:id" element={<DebtDetailPage />} />
      </Routes>,
      td,
      `/debts/${DEBT_ID}`,
    );
    await waitFor(() => expect(screen.queryByText('Загрузка…')).toBeNull());
    await chooseMenuAction('Платить частями');
    await findByRole('dialog', { name: 'Платить частями' });
    await user.click(chip('Кошелёк', 'Наличные'));
    await tapAmount('100');
    await user.click(button('Создать платежи'));
    expect(norm(screen.getByRole('dialog', { name: 'Платить частями' }).textContent)).toContain('Курса пока нет');
    expect(await storeOf(td).db.recurring_rules.count()).toBe(0);
    await user.type(screen.getByRole('textbox', { name: /^Курс: сколько с\. за 1 \$/ }), '11');
    await user.click(button('Создать платежи'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Платить частями' })).toBeNull());
    expect((await storeOf(td).db.recurring_rules.toArray())[0]).toMatchObject({ amountMinor: 110_000, debtAmountMinor: 10_000 });
  });
});
