import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findByRole, screen, user, waitFor } from '@/components/testUtils';
import { summarizeMonth, type Store } from '@/db';
import { formatMinor } from '@/domain/money';
import {
  choose,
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
import DebtsPage from './DebtsPage';

beforeEach(pinToday);
afterEach(() => {
  unpinToday();
  vi.restoreAllMocks();
});

const DEBT_ID = '0d6c0d3e-5a3b-4f43-9c59-7b4b0d3a2222';
const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const text = (el: Element | null) => norm(el?.textContent);
const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`);
const button = (name: string | RegExp) => screen.getByRole('button', { name });

type DebtInput = Parameters<Store['debts']['create']>[0];

/** Страница долга в USD («я должен» 100 $) с расходом сомони-кошелька: списано 1 150 с., погашено 100 $. */
async function showDetail(debt: Partial<DebtInput> = {}, pay: Partial<Parameters<Store['transactions']['create']>[0]> | null = {}) {
  const ids = { cash: '' };
  const td = opsDeps([table()], {
    setup: async (s) => {
      ids.cash = (await s.db.wallets.toArray()).find((w) => w.name === 'Наличные')!.id;
      await s.transactions.create({ kind: 'income', walletId: ids.cash, amountMinor: 1_000_000, occurredOn: '2026-09-30' });
      const d = await s.debts.create(
        { direction: 'borrowed', counterparty: 'Бахтиёр', principalMinor: 10_000, currency: 'USD', openedOn: '2026-10-01', ...debt },
        { id: DEBT_ID },
      );
      if (pay !== null) {
        await s.transactions.create({ kind: d.direction === 'borrowed' ? 'expense' : 'income', walletId: ids.cash, amountMinor: 115_000, debtAmountMinor: 10_000, occurredOn: '2026-10-05', debtId: d.id, ...pay });
      }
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
  return { td, ids };
}

describe('курсовая разница на странице долга (только для справки)', () => {
  it('я должен: взял $100 по 11, вернул по 11,5 — потеря 50 с.; курс займа и разница в сводке, разница в строке платежа', async () => {
    await showDetail({ loanFxRate: 11, loanFxBase: 'TJS' });
    expect(text(byId('debt-loan-rate'))).toContain('1 $ = 11 с.');
    const diff = text(byId('debt-fx-diff'));
    expect(diff).toMatch(/−\s?50/);
    expect(text(byId('debt-summary'))).toContain('только для справки');
    expect(text(byId('payment-fx-diff'))).toMatch(/−\s?50/);
  });

  it('мне должны: получил по 11,5 то, что выдал по 11, — выгода 50 с.', async () => {
    await showDetail({ direction: 'lent', loanFxRate: 11, loanFxBase: 'TJS' });
    expect(text(byId('debt-fx-diff'))).toMatch(/\+\s?50/);
  });

  it('курс займа неизвестен (старый долг «на бумаге»): разницы нет', async () => {
    await showDetail();
    expect(byId('debt-fx-diff')).toBeNull();
    expect(byId('debt-loan-rate')).toBeNull();
    expect(byId('payment-fx-diff')).toBeNull();
  });

  it('базовая валюта курса займа не совпадает с базовой валютой платежа: разницы нет', async () => {
    await showDetail({ loanFxRate: 0.9, loanFxBase: 'EUR' });
    expect(byId('debt-fx-diff')).toBeNull();
  });

  it('долг в базовой валюте курсовой разницы не имеет', async () => {
    await showDetail({ currency: 'TJS', principalMinor: 115_000 }, { debtAmountMinor: undefined });
    expect(byId('debt-fx-diff')).toBeNull();
    expect(byId('debt-loan-rate')).toBeNull();
  });
});

describe('курс займа при погашении старого долга', () => {
  it('в форме платежа можно необязательно ввести курс займа: он сохраняется в долг, и разница появляется', async () => {
    const { td } = await showDetail({}, null);
    await user.click(button('Добавить платёж'));
    await findByRole('dialog', { name: 'Платёж по долгу' });
    await user.click(chip('Кошелёк', 'Наличные'));
    const loan = screen.getByRole('textbox', { name: /^Курс на момент займа/ }) as HTMLInputElement;
    await user.type(loan, '11');
    await user.click(button('Записать платёж'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Платёж по долгу' })).toBeNull());
    expect(await storeOf(td).db.debts.get(DEBT_ID)).toMatchObject({ loanFxRate: 11, loanFxBase: 'TJS' });
    // списано 100 $ × 10,9 = 1 090 с., а по курсу займа 11 это было бы 1 100 с. — я заплатил на 10 с. меньше (выгода)
    await waitFor(() => expect(text(byId('debt-fx-diff'))).toMatch(/\+\s?10/));
  });

  it('поле курса займа не показывается, если он уже известен или долг в базовой валюте', async () => {
    await showDetail({ loanFxRate: 11, loanFxBase: 'TJS' }, null);
    await user.click(button('Добавить платёж'));
    await findByRole('dialog', { name: 'Платёж по долгу' });
    await user.click(chip('Кошелёк', 'Наличные'));
    expect(screen.queryByRole('textbox', { name: /^Курс на момент займа/ })).toBeNull();
  });
});

describe('курс займа в форме нового долга', () => {
  async function showDebts() {
    const td = opsDeps([table()]);
    await showApp(<><DebtsPage /><LocationProbe /></>, td, '/debts');
    await findByRole('heading', { name: 'Долги', level: 1 });
    await waitFor(() => expect(screen.queryByText('Загрузка…')).toBeNull());
    return td;
  }
  const open = async () => {
    await user.click(screen.getByRole('button', { name: 'Новый долг' }));
    await findByRole('dialog', { name: 'Новый долг' });
  };
  const loanField = () => screen.queryByRole('textbox', { name: /^Курс на момент займа/ }) as HTMLInputElement | null;
  const fill = async (name: string, amount: string) => {
    await user.type(screen.getByRole('textbox', { name: /^(Кому я дал|У кого я взял)$/ }), name);
    await tapAmount(amount);
    await user.click(button('Сохранить'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Новый долг' })).toBeNull());
  };

  it('долг в валюте, отличной от базовой, «на бумаге»: поле подставлено по текущему курсу и сохраняется', async () => {
    const td = await showDebts();
    await open();
    choose('Валюта', 'USD — Доллар США');
    // с движением денег у выдачи свой курс в снимке операции, поле нужно только долгу «на бумаге»
    expect(loanField()).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'Записать движение денег' }));
    await waitFor(() => expect(loanField()?.value).toBe('10,9'));
    await fill('Джон', '20');
    expect((await storeOf(td).db.debts.toArray())[0]).toMatchObject({ currency: 'USD', loanFxRate: 10.9, loanFxBase: 'TJS' });
  });

  it('поле можно очистить: курса займа не будет', async () => {
    const td = await showDebts();
    await open();
    choose('Валюта', 'USD — Доллар США');
    await user.click(screen.getByRole('checkbox', { name: 'Записать движение денег' }));
    await waitFor(() => expect(loanField()?.value).toBe('10,9'));
    await user.clear(loanField()!);
    await fill('Джон', '20');
    expect((await storeOf(td).db.debts.toArray())[0]).toMatchObject({ currency: 'USD', loanFxRate: null, loanFxBase: null });
  });

  it('долг в базовой валюте: поля курса нет', async () => {
    await showDebts();
    await open();
    expect(loanField()).toBeNull();
  });

  it('курс займа можно поправить в правке долга', async () => {
    const { td } = await showDetail({ loanFxRate: 11, loanFxBase: 'TJS' });
    await user.click(button('Править'));
    await findByRole('dialog', { name: 'Правка долга' });
    const field = screen.getByRole('textbox', { name: /^Курс на момент займа/ }) as HTMLInputElement;
    expect(field.value).toBe('11');
    await user.clear(field);
    await user.type(field, '11,2');
    await user.click(button('Сохранить'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Правка долга' })).toBeNull());
    expect(await storeOf(td).db.debts.get(DEBT_ID)).toMatchObject({ loanFxRate: 11.2, loanFxBase: 'TJS' });
  });
});

describe('курсовая разница не входит в доходы и расходы', () => {
  it('платёж по долгу с другой валюты не попадает в расходы месяца, только в «по долгам»', async () => {
    const { td } = await showDetail({ loanFxRate: 11, loanFxBase: 'TJS' });
    const rows = await storeOf(td).db.transactions.where('occurredOn').between('2026-10-01', '2026-10-31', true, true).toArray();
    const s = summarizeMonth(rows, '2026-10', 'TJS');
    expect(s.expenseMinor).toBe(0);
    expect(s.debtOutMinor).toBe(115_000);
    expect(formatMinor(s.debtOutMinor, 'TJS')).toBeTruthy();
  });
});
