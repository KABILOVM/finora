import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, user, waitFor } from '@/components/testUtils';
import type { Store } from '@/db';
import {
  amountField,
  catBtn,
  categoryByName,
  chipLabels,
  clickSave,
  liveTxs,
  openAddSheet,
  opsDeps,
  table,
  tapAmount,
} from '@/features/transactions/__fixtures__/opsKit';
import { resetSavedForTests } from '@/features/transactions/savedTx';
import { todayLocal } from '@/lib/dates';

afterEach(() => {
  vi.restoreAllMocks();
  resetSavedForTests();
});

const GROUP = 'Частые категории';
const strip = () => screen.queryByRole('group', { name: GROUP });
const names = () => Array.from(strip()?.querySelectorAll('button') ?? []).map((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim());
const quick = (name: string): HTMLElement => {
  const hit = Array.from(strip()?.querySelectorAll('button') ?? []).find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim() === name);
  if (!hit) throw new Error(`В полоске нет «${name}»: ${names().join(', ')}`);
  return hit;
};
const tile = () => document.querySelector('button[aria-label^="Категория:"]')?.getAttribute('aria-label');

/** Такси (подкатегория «Транспорта») — 3 раза, «Еда» — 2, «Здоровье» — 1. */
async function seedUse(s: Store) {
  const cash = (await s.db.wallets.toArray())[0]!.id;
  const cats = await s.db.categories.toArray();
  const id = (name: string) => cats.find((c) => c.name === name && c.kind === 'expense')!.id;
  const taxi = (await s.categories.create({ name: 'Такси-такси', kind: 'expense', icon: '🚕', color: '#2563eb', parentId: id('Транспорт') })).id;
  const add = (categoryId: string, times: number) =>
    Promise.all(Array.from({ length: times }, () => s.transactions.create({ kind: 'expense', walletId: cash, amountMinor: 100, categoryId, occurredOn: todayLocal() })));
  await add(taxi, 3);
  await add(id('Еда'), 2);
  await add(id('Здоровье'), 1);
}
const used = () => opsDeps([table()], { setup: seedUse });

describe('полоска частых категорий в «Новой операции»', () => {
  it('самые частые первыми, подкатегория — наравне со всеми; не больше восьми', async () => {
    await openAddSheet(used());
    expect(names().slice(0, 3)).toEqual(['Транспорт › Такси-такси', 'Еда', 'Здоровье']);
    expect(names()).toHaveLength(8);
    expect(quick('Транспорт › Такси-такси').textContent).toBe('Такси-такси');
  });

  it('первая операция: частых ещё нет — обычный порядок категорий, как в списке', async () => {
    await openAddSheet();
    const shown = names();
    expect(shown).toHaveLength(8);
    // в сетке первой стоит плитка «Новая»
    expect(chipLabels('Категория').filter((x) => x !== 'Новая').slice(0, 8)).toEqual(shown);
  });

  it('одно нажатие — категория выбрана: видна на плитке и записывается; список открывать не нужно', async () => {
    const { td, onClose } = await openAddSheet(used());
    await tapAmount('20');
    await user.click(quick('Еда'));
    expect(quick('Еда').getAttribute('aria-pressed')).toBe('true');
    expect(tile()).toBe('Категория: Еда');
    expect(screen.queryByRole('group', { name: 'Категория' })).toBeNull();
    await clickSave();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const food = await categoryByName(td, 'Еда');
    const saved = (await liveTxs(td)).find((t) => t.amountMinor === 2000);
    expect(saved?.categoryId).toBe(food.id);
  });

  it('после выбора снова печатается сумма; повторное нажатие снимает выбор', async () => {
    await openAddSheet(used());
    await user.click(quick('Еда'));
    expect(document.activeElement).toBe(amountField());
    await user.click(quick('Здоровье'));
    expect(quick('Еда').getAttribute('aria-pressed')).toBe('false');
    expect(tile()).toBe('Категория: Здоровье');
    await user.click(quick('Здоровье'));
    expect(tile()).toBe('Категория: не выбрана');
  });

  it('у дохода — свои категории, у перевода полоски нет', async () => {
    await openAddSheet(used());
    await user.click(screen.getByRole('radio', { name: 'Доход' }));
    expect(names()).toContain('Зарплата');
    expect(names()).not.toContain('Еда');
    await user.click(screen.getByRole('radio', { name: 'Перевод' }));
    expect(strip()).toBeNull();
  });

  it('пока открыт полный список, полоска под ним не мешает; выбор из списка отмечен и в полоске', async () => {
    await openAddSheet(used());
    const food = catBtn('Еда');
    expect(strip()).toBeNull();
    await user.click(food);
    expect(quick('Еда').getAttribute('aria-pressed')).toBe('true');
  });

  it('порядок не меняется после «Ещё одну»: кнопки не прыгают под пальцем', async () => {
    const { td } = await openAddSheet(used());
    const before = names();
    for (const sum of ['1', '2', '3']) {
      await tapAmount(sum);
      await user.click(quick('Здоровье'));
      await user.click(screen.getByRole('button', { name: 'Сохранить и добавить ещё одну' }));
      await waitFor(async () => expect((await liveTxs(td)).some((t) => t.amountMinor === Number(sum) * 100 && t.kind === 'expense')).toBe(true));
      await waitFor(() => expect(tile()).toBe('Категория: не выбрана'));
    }
    expect(names()).toEqual(before);
  });
});
