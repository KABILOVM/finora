import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen, user } from '@/components/testUtils';
import { readSnowQuality, saveSnowQuality } from '@/season/snowQuality';
import { SNOW_TIER_EVENT } from '@/season/snowTierNow';
import { AppearanceSection } from './AppearanceSection';

const reset = () => {
  localStorage.clear();
  for (const a of ['data-theme', 'data-accent', 'data-skin', 'data-look', 'data-fx', 'data-snow-tier', 'style']) document.documentElement.removeAttribute(a);
  document.head.innerHTML = '';
};
beforeEach(reset);
afterEach(reset);

const open = () =>
  render(
    <MemoryRouter>
      <AppearanceSection />
    </MemoryRouter>,
  );
const note = () => document.querySelector('[data-testid="skin-colors-note"]');
const current = () => document.querySelector('[data-testid="skin-current"]') as HTMLAnchorElement;

describe('«Оформление»: образ и цвет акцента', () => {
  it('по умолчанию «Классика»: строка образа ведёт на витрину, цвет акцента виден, пояснения про образ нет', () => {
    open();
    expect(current().getAttribute('href')).toBe('/settings/skins');
    expect(screen.getByRole('link', { name: 'Образ: Классика. Выбрать другой' })).toBe(current());
    expect(screen.getByText('Цвет акцента')).toBeInTheDocument();
    expect(note()).toBeNull();
  });

  it('«Классика (прежняя)» тоже берёт цвет у акцента: выбор цвета на месте', () => {
    localStorage.setItem('finora-skin', 'legacy');
    open();
    expect(current().textContent).toContain('Классика (прежняя)');
    expect(screen.getByText('Цвет акцента')).toBeInTheDocument();
    expect(note()).toBeNull();
  });

  it('у образа со своей палитрой выбор цвета спрятан, и объяснено почему; выбранный раньше акцент не теряется', () => {
    localStorage.setItem('finora-accent', 'teal');
    localStorage.setItem('finora-skin', 'real');
    open();
    expect(current().textContent).toContain('Реал Мадрид');
    expect(screen.queryByText('Цвет акцента')).toBeNull();
    expect(note()?.textContent).toContain('Цвета задаёт образ «Реал Мадрид»');
    expect(localStorage.getItem('finora-accent')).toBe('teal');
  });

  it('свой образ: в строке его название, а если его больше нет в хранилище — «Свой образ»', () => {
    localStorage.setItem('finora-skin', 'custom');
    open();
    expect(current().textContent).toContain('Свой образ');
    expect(screen.queryByText('Цвет акцента')).toBeNull();
  });

  it('«Живой фон и эффекты»: включены по умолчанию; выключение ставит data-fx="off" и запоминается на устройстве', async () => {
    open();
    const fx = screen.getByRole('switch', { name: 'Живой фон и эффекты' });
    expect(fx.getAttribute('aria-checked')).toBe('true');
    expect(document.documentElement.hasAttribute('data-fx')).toBe(false);
    await user.click(fx);
    expect(fx.getAttribute('aria-checked')).toBe('false');
    expect(document.documentElement.getAttribute('data-fx')).toBe('off');
    expect(localStorage.getItem('finora-fx')).toBe('off');
    await user.click(fx);
    expect(document.documentElement.hasAttribute('data-fx')).toBe(false);
    expect(localStorage.getItem('finora-fx')).toBeNull();
  });

  it('«Сезонные эффекты»: по умолчанию «Авто»; выбранный сезон или «Выкл» запоминается на устройстве', async () => {
    open();
    const group = screen.getByRole('group', { name: 'Сезонные эффекты' });
    const chips = Array.from(group.querySelectorAll('button'));
    const chip = (name: RegExp) => chips.find((b) => name.test(b.textContent ?? ''))!;
    expect(chips).toHaveLength(7);
    expect(chip(/Новый год/)).toBeDefined();
    expect(chip(/Авто/).getAttribute('aria-pressed')).toBe('true');
    await user.click(chip(/Зима/));
    expect(chip(/Зима/).getAttribute('aria-pressed')).toBe('true');
    expect(chip(/Авто/).getAttribute('aria-pressed')).toBe('false');
    expect(localStorage.getItem('finora-season')).toBe('winter');
    await user.click(chip(/Выкл/));
    expect(localStorage.getItem('finora-season')).toBe('off');
    await user.click(chip(/Авто/));
    expect(localStorage.getItem('finora-season')).toBeNull();
  });

  it('эффекты выключены — выбора сезона нет: без эффектов сезон не показывается', async () => {
    open();
    await user.click(screen.getByRole('switch', { name: 'Живой фон и эффекты' }));
    expect(screen.queryByRole('group', { name: 'Сезонные эффекты' })).toBeNull();
    await user.click(screen.getByRole('switch', { name: 'Живой фон и эффекты' }));
    expect(screen.getByRole('group', { name: 'Сезонные эффекты' })).toBeInTheDocument();
  });

  it('«Качество снега»: четыре режима, по умолчанию «Авто»; выбор запоминается; без эффектов выбора нет', async () => {
    open();
    const group = screen.getByRole('group', { name: 'Качество снега' });
    const chips = Array.from(group.querySelectorAll('button'));
    expect(chips.map((b) => b.textContent?.trim())).toEqual(['Авто', 'Лёгкий', 'Живой', 'Кино']);
    expect(chips[0]!.getAttribute('aria-pressed')).toBe('true');
    await user.click(chips[3]!);
    expect(readSnowQuality()).toBe('cinema');
    await user.click(screen.getByRole('switch', { name: 'Живой фон и эффекты' }));
    expect(screen.queryByRole('group', { name: 'Качество снега' })).toBeNull();
  });

  it('«Авто» и снег идёт — подпись говорит, какой режим выбран сейчас', () => {
    open();
    expect(document.body.textContent).not.toContain('Сейчас — ');
    act(() => {
      document.documentElement.setAttribute('data-snow-tier', 'live');
      window.dispatchEvent(new Event(SNOW_TIER_EVENT));
    });
    expect(document.body.textContent).toContain('Сейчас — Живой');
  });

  it('выбрано «Кино», а устройство его не тянет (нет WebGL) — подпись объясняет, что идёт «Живой»', () => {
    saveSnowQuality('cinema');
    open();
    act(() => {
      document.documentElement.setAttribute('data-snow-tier', 'live');
      window.dispatchEvent(new Event(SNOW_TIER_EVENT));
    });
    expect(document.body.textContent).toContain('Сейчас — Живой: «Кино» на этом устройстве не работает.');
    act(() => {
      document.documentElement.setAttribute('data-snow-tier', 'cinema');
      window.dispatchEvent(new Event(SNOW_TIER_EVENT));
    });
    expect(document.body.textContent).not.toContain('Сейчас — ');
  });
});
