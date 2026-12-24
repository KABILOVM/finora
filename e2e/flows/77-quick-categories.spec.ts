import { addLink, addTx, dismissToasts, expect, goSection, isPhone, openApp, sheet, shot, tapAmount, test } from '../helpers';
import type { Locator, Page } from '@playwright/test';

const strip = (dlg: Locator): Locator => dlg.getByRole('group', { name: 'Частые категории' });
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  expect(b).not.toBeNull();
  return b!;
};

async function openNew(page: Page): Promise<Locator> {
  await addLink(page).click();
  const dlg = sheet(page, 'Новая операция');
  await expect(dlg).toBeVisible();
  return dlg;
}

/** На сколько пикселей не помещается содержимое окна (0 — прокрутки нет). */
const overflow = (dlg: Locator) =>
  dlg.locator('.overflow-y-auto').first().evaluate((el) => Math.max(0, el.scrollHeight - el.clientHeight));

test('частая категория — первой в полоске; одно нажатие, и трата записана с ней', async ({ page }, testInfo) => {
  await openApp(page);
  await addTx(page, { amount: '10', category: 'Здоровье' });
  await addTx(page, { amount: '15', category: 'Здоровье' });
  await addTx(page, { amount: '12', category: 'Транспорт' });
  await dismissToasts(page);

  const dlg = await openNew(page);
  await expect(strip(dlg).getByRole('button').nth(0)).toHaveAccessibleName('Здоровье');
  await expect(strip(dlg).getByRole('button').nth(1)).toHaveAccessibleName('Транспорт');
  await tapAmount(page, '33');
  await strip(dlg).getByRole('button', { name: 'Здоровье' }).click();
  await expect(strip(dlg).getByRole('button', { name: 'Здоровье' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dlg.getByRole('button', { name: 'Категория: Здоровье' })).toBeVisible();
  await shot(page, '77-quick-category', testInfo);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForTimeout(500);
  await shot(page, '77-quick-category-dark', testInfo);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  // напоминания о категории нет: сохраняется с первого раза
  await dlg.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(dlg).toBeHidden();
  await dismissToasts(page);
  await goSection(page, 'Операции');
  await expect(page.getByRole('region').getByRole('button').filter({ hasText: '33' }).first()).toContainText('Здоровье');
});

test('под открытым списком категорий полоска не нажимается, а форма не прыгает', async ({ page }) => {
  await openApp(page);
  const dlg = await openNew(page);
  const pad = dlg.getByRole('group', { name: 'Цифровая клавиатура' });
  await expect(strip(dlg)).toBeVisible();
  await page.waitForTimeout(400); // окно доехало
  const before = await box(pad);
  await dlg.getByRole('button', { name: /^Категория:/ }).click();
  await expect(dlg.getByRole('group', { name: 'Категория' })).toBeVisible();
  await expect(strip(dlg)).toBeHidden();
  expect(Math.abs((await box(pad)).y - before.y)).toBeLessThan(1);
});

for (const v of [
  { w: 390, h: 844, names: true },
  { w: 375, h: 812, names: true },
  { w: 390, h: 750, names: false },
  { w: 375, h: 667, names: false },
  { w: 390, h: 664, names: false },
]) {
  test(`телефон ${v.w}×${v.h}: полоска и все цифры помещаются без прокрутки`, async ({ page }, testInfo) => {
    test.skip(!isPhone(page), 'размер окна задаётся только для телефона');
    await page.setViewportSize({ width: v.w, height: v.h });
    await openApp(page);
    const dlg = await openNew(page);
    const first = strip(dlg).getByRole('button').first();
    await expect(first).toBeVisible();
    expect(await overflow(dlg)).toBeLessThanOrEqual(1);
    await expect(first.locator('span').last()).toBeVisible({ visible: v.names });
    const b = await box(first);
    expect(b.height).toBeGreaterThanOrEqual(44);
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await shot(page, `77-fit-${v.w}x${v.h}`, testInfo);
  });
}

test('совсем низкий экран 320×568: полоски нет, цифры 1–9 на виду', async ({ page }) => {
  test.skip(!isPhone(page), 'размер окна задаётся только для телефона');
  await page.setViewportSize({ width: 320, height: 568 });
  await openApp(page);
  const dlg = await openNew(page);
  await expect(strip(dlg)).toBeHidden();
  const nine = await box(dlg.getByRole('group', { name: 'Цифровая клавиатура' }).getByRole('button', { name: '9', exact: true }));
  const save = await box(dlg.getByRole('button', { name: 'Сохранить', exact: true }));
  expect(nine.y + nine.height).toBeLessThanOrEqual(save.y);
});
