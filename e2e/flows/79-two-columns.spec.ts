import type { Locator, Page } from '@playwright/test';
import { addTx, dismissToasts, expect, goSection, isPhone, openApp, shot, test } from '../helpers';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
/**
 * Места всех блоков в один и тот же миг. По одному их мерить нельзя: после новой операции «Главная» сама подкручивает её строку в поле
 * зрения, и прокрутка попадает между замерами.
 */
const boxes = async (page: Page, ...locators: Locator[]): Promise<Box[]> => {
  for (const l of locators) await expect(l).toBeVisible();
  const handles = await Promise.all(locators.map((l) => l.elementHandle()));
  return page.evaluate((els) => els.map((e) => (e as Element).getBoundingClientRect().toJSON() as Box), handles);
};
const noHorizontalScroll = async (page: Page): Promise<void> =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
/** Сколько пустоты нужно пролистать под последней карточкой. Страница целиком помещается в окно — листать нечего, ноль. */
const tail = (page: Page): Promise<number> =>
  page.evaluate(() => {
    if (document.documentElement.scrollHeight <= window.innerHeight) return 0;
    const cards = [...document.querySelectorAll('#main .card')].map((e) => e.getBoundingClientRect().bottom + window.scrollY);
    return document.documentElement.scrollHeight - Math.max(...cards);
  });

test.beforeEach(async ({ page }) => {
  await openApp(page);
  await addTx(page, { kind: 'income', amount: '5000', category: 'Зарплата' });
  await addTx(page, { amount: '120', category: 'Еда' });
  await dismissToasts(page);
});

test('«Главная»: на компьютере итог и кошельки рядом, на телефоне — друг под другом', async ({ page }, testInfo) => {
  await goSection(page, 'Главная');
  const [hero, recent, wallets] = (await boxes(
    page,
    page.getByTestId('home-total'),
    page.locator('[data-home-block="recent"]'),
    page.locator('[data-home-block="wallets"]'),
  )) as [Box, Box, Box];
  expect(recent.y).toBeGreaterThan(hero.y + hero.height - 1);
  if (isPhone(page)) {
    expect(wallets.y).toBeGreaterThan(recent.y + recent.height - 1);
  } else {
    expect(wallets.x, 'кошельки — в правой колонке').toBeGreaterThan(hero.x + hero.width);
    expect(wallets.y).toBeLessThan(hero.y + 20);
    expect(Math.abs(wallets.width - hero.width), 'колонки одной ширины').toBeLessThan(2);
  }
  await noHorizontalScroll(page);
  await shot(page, '79-home', testInfo);
});

test('«Аналитика»: на компьютере графики справа от списков, вкладки и месяц в одном ряду; внизу нет пустоты', async ({ page }, testInfo) => {
  await goSection(page, 'Аналитика');
  const [summary, months, tabs, prev] = (await boxes(
    page,
    page.getByTestId('analytics-summary'),
    page.locator('.card', { has: page.getByRole('heading', { name: 'Доходы и расходы по месяцам' }) }),
    page.getByRole('radiogroup', { name: 'Раздел аналитики' }),
    page.getByRole('button', { name: 'Предыдущий месяц' }),
  )) as [Box, Box, Box, Box];
  if (isPhone(page)) {
    expect(months.y).toBeGreaterThan(summary.y + summary.height);
    expect(prev.y).toBeGreaterThan(tabs.y + tabs.height - 1);
  } else {
    expect(months.x).toBeGreaterThan(summary.x + summary.width);
    expect(prev.x).toBeGreaterThan(tabs.x + tabs.width);
    expect(prev.y).toBeLessThan(tabs.y + tabs.height);
  }
  await noHorizontalScroll(page);
  await shot(page, '79-analytics', testInfo);
  for (const tab of ['Обзор', 'Календарь', 'Периоды']) {
    await page.getByRole('radio', { name: tab, exact: true }).click();
    await expect(page.locator('#main .card').first()).toBeVisible();
    // снизу остаётся только поле страницы (на телефоне — место под меню)
    await expect.poll(() => tail(page), tab).toBeLessThan(180);
    await noHorizontalScroll(page);
  }
});

test('окно сузили — обе страницы снова одним столбцом', async ({ page }) => {
  test.skip(isPhone(page), 'ширина окна меняется на компьютере');
  await page.setViewportSize({ width: 1180, height: 800 });
  await goSection(page, 'Главная');
  const [recent, wallets] = (await boxes(page, page.locator('[data-home-block="recent"]'), page.locator('[data-home-block="wallets"]'))) as [Box, Box];
  expect(wallets.y).toBeGreaterThan(recent.y);
  await expect(page.locator('[data-columns]')).toHaveCount(0);
  await page.setViewportSize({ width: 1400, height: 800 });
  await expect(page.locator('[data-columns]')).toHaveCount(1);
  await goSection(page, 'Аналитика');
  await expect(page.locator('[data-columns]')).toHaveCount(1);
  await page.setViewportSize({ width: 1180, height: 800 });
  await expect(page.locator('[data-columns]')).toHaveCount(0);
});

test('длинный итог не обрезается краем карточки «Всего»', async ({ page }, testInfo) => {
  await addTx(page, { kind: 'income', amount: '123456789,50', category: 'Зарплата' });
  await dismissToasts(page);
  await goSection(page, 'Главная');
  const amount = page.getByTestId('home-total-amount');
  await expect(amount).toContainText(/123\s461\s669,50/);
  await expect.poll(() => amount.evaluate((e) => e.scrollWidth - e.clientWidth), 'сумма шире своего места').toBeLessThanOrEqual(0);
  await shot(page, '79-long-total', testInfo);
});
