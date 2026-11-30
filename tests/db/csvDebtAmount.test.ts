import { describe, expect, it } from 'vitest';
import { buildTransactionsCsv } from '@/db/backupCsv';
import { tx } from './helpers';

/**
 * CSV не менялся: платёж по долгу с кошелька другой валюты — обычная строка в валюте кошелька (списание), без колонки «сумма в валюте
 * долга». Полные данные (в том числе debtAmountMinor) лежат в JSON-копии.
 */
describe('CSV: кросс-валютный платёж по долгу', () => {
  const wallets = [{ id: 'w1', name: 'Нал', currency: 'TJS' }];

  it('заголовок прежний (10 колонок, заметка последняя); платёж — расход в сомони на сумму списания', () => {
    const row = tx({ id: 'a', walletId: 'w1', amountMinor: 115_000, debtId: 'd1', debtAmountMinor: 10_000, note: 'Банк' });
    const lines = buildTransactionsCsv([row], wallets, []).replace(/^﻿/, '').trim().split(/\r?\n/);
    expect(lines[0]).toBe('Дата;Вид;Кошелёк;Категория;Сумма;Валюта;Кошелёк зачисления;Сумма зачисления;Валюта зачисления;Заметка');
    expect(lines[1]).toBe('2026-10-05;Расход;Нал;;1150,00;TJS;;;;Банк');
    expect(lines).toHaveLength(2);
  });
});
