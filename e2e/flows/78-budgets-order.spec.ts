import type { Locator, Page } from '@playwright/test';
import { addTx, dismissToasts, expect, goSection, isPhone, openApp, sheet, shot, test } from '../helpers';

const top = async (l: Locator): Promise<number> => {
  const b = await l.boundingBox();
  expect(b).not.toBeNull();
  return b!.y;
};
const heading = (page: Page, name: string): Locator => page.getByRole('heading', { name, exact: true });

/** Доход, трата, лимит на «Еду» и цель: на «Бюджетах» есть все разделы. */
async function seed(page: Page): Promise<void> {
  await openApp(page);
  await addTx(page, { kind: 'income', amount: '5000', category: 'Зарплата' });
  await addTx(page, { amount: '120', category: 'Еда' });
  await dismissToasts(page);
  await goSection(page, 'Бюджеты');
  await page.getByRole('button', { name: 'Поставить цель', exact: true }).click();
  const dlg = sheet(page, 'Новая цель');
  await dlg.getByRole('textbox', { name: 'Название' }).fill('Отпуск');
  await dlg.getByRole('textbox', { name: /^Сколько накопить/ }).fill('3000');
  await dlg.getByRole('button', { name: 'Через 3 месяца' }).click();
  await dlg.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(dlg).toBeHidden();
  await dismissToasts(page);
}

test('лимиты — сразу под «Осталось на день», ниже траты в день и цели', async ({ page }, testInfo) => {
  await seed(page);
  const limits = heading(page, 'Лимиты на месяц');
  await limits.scrollIntoViewIfNeeded();
  const y = [await top(heading(page, 'Осталось на день')), await top(limits), await top(heading(page, 'Траты в день')), await top(heading(page, 'Цели накопления'))];
  expect([...y].sort((a, b) => a - b)).toEqual(y);
  await shot(page, '78-budgets-order', testInfo);
});

test('строка целей на «Главной» открывает «Бюджеты» сразу на целях; «Назад» возвращает на «Главную»', async ({ page }) => {
  await seed(page);
  await goSection(page, 'Главная');
  await page.getByTestId('widget-goal-line').click();
  await expect(heading(page, 'Бюджеты')).toBeAttached();
  const goals = heading(page, 'Цели накопления');
  await expect(goals).toBeInViewport();
  // заголовок не спрятан под шапкой телефона
  await page.waitForTimeout(600);
  expect(await top(goals)).toBeGreaterThan(isPhone(page) ? 40 : 0);
  await expect(page).toHaveURL(/#\/budgets$/);
  await page.goBack();
  await expect(heading(page, 'Главная')).toBeAttached();
});
