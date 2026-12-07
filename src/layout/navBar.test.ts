import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_BAR } from '@/app/sections';
import { parseBar, placeInBar, readBar, saveBar } from './navBar';

afterEach(() => localStorage.clear());

describe('кнопки нижней панели: выбор хранится на устройстве', () => {
  it('по умолчанию — Главная, Операции, Аналитика', () => {
    expect(DEFAULT_BAR).toEqual(['home', 'transactions', 'analytics']);
    expect(readBar()).toEqual(DEFAULT_BAR);
  });

  it('выбор запоминается; выбор «как было» удаляет запись', () => {
    saveBar(['wallets', 'debts', 'home']);
    expect(readBar()).toEqual(['wallets', 'debts', 'home']);
    saveBar(DEFAULT_BAR);
    expect(localStorage.getItem('finora-nav-bar')).toBeNull();
  });

  it.each([
    ['', 'пусто'],
    ['wallets,debts', 'кнопок меньше трёх'],
    ['wallets,debts,home,budgets', 'кнопок больше трёх'],
    ['wallets,wallets,home', 'повтор'],
    ['wallets,nope,home', 'неизвестный раздел'],
    ['wallets,more,home', '«Ещё» — не раздел'],
  ])('испорченная запись (%s — %s) — снова как было', (raw) => {
    expect(parseBar(raw)).toEqual(DEFAULT_BAR);
  });

  it('раздел ставится на место кнопки; если он уже стоит в другой — они меняются местами', () => {
    expect(placeInBar(DEFAULT_BAR, 1, 'wallets')).toEqual(['home', 'wallets', 'analytics']);
    expect(placeInBar(DEFAULT_BAR, 0, 'analytics')).toEqual(['analytics', 'transactions', 'home']);
    expect(placeInBar(DEFAULT_BAR, 2, 'analytics')).toEqual(DEFAULT_BAR);
  });
});
