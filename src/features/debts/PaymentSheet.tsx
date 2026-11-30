import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AmountInput } from '@/components/AmountInput';
import { Button } from '@/components/Button';
import { ChipPicker } from '@/components/ChipPicker';
import { TextInput } from '@/components/Field';
import { Sheet } from '@/components/Sheet';
import { useToast } from '@/components/Toast';
import { ValidationError, newId, useSettings, useStore, useUpcoming, useWallets } from '@/db';
import { isLivePlanOf, PLAN_PAID_NOTE, type DebtState } from '@/domain/debts';
import { formatMinor } from '@/domain/money';
import type { CurrencyCode, Debt, IsoDate, LocalRow, Minor } from '@/domain/types';
import { FieldGroup } from '@/features/transactions/FieldGroup';
import { FxNotice } from '@/features/transactions/FxNotice';
import { endSentence } from '@/features/transactions/txDisplay';
import { NOTE_MAX, parseRateText } from '@/features/transactions/txForm';
import { currencyInfo } from '@/domain/currency';
import { longDate } from '@/features/budgets/budgetText';
import { todayLocal } from '@/lib/dates';
import { daysBetween, relativeText } from '@/recurring/upcoming';
import { saveDebtLoanRate, savePayment } from './debtActions';
import { overpayOf, validatePayment, type PaymentFormErrors } from './debtForm';
import { DayField } from './DebtDates';
import { ruDateShort } from './debtText';
import { rankWallets, usePopularity } from '@/features/transactions/popularity';
import { CrossFxFields } from './CrossFxFields';
import { useCrossFx } from './useCrossFx';
import { useWalletFx } from './useWalletFx';

/** Плановую дату ближе стольких дней вперёд ручной платёж может закрыть («Это плановый платёж»). */
export const PLANNED_AHEAD_DAYS = 3;

export interface PaymentSheetProps {
  debt: LocalRow<Debt>;
  state: DebtState;
  base: CurrencyCode;
  onClose: () => void;
}

/**
 * Платёж по долгу: кошелёк (по умолчанию той же валюты, что долг), сумма в валюте долга (по умолчанию — весь остаток), дата, заметка.
 * Кошелёк в другой валюте тоже годится: под суммой появляются «Спишется» и «Курс» (сумма долга — якорь, см. crossFx.ts), а платёж
 * хранит и списание, и сумму в валюте долга. Больше остатка — только после явного подтверждения «Это переплата».
 * Сам платёж — обычная операция с debtId (для «мне должны» доход, для «я должен» расход).
 * Есть план «Платить частями» и непроведённая плановая дата (просроченная, сегодня или в ближайшие дни) — отметка «Это плановый
 * платёж» (включена) после записи пропускает ближайшую к платежу дату с заметкой PLAN_PAID_NOTE, чтобы план не провёл платёж
 * второй раз, а «Пропущенные» не предлагали его «Вернуть».
 */
export function PaymentSheet({ debt, state, base, onClose }: PaymentSheetProps) {
  const store = useStore();
  const toast = useToast();
  const wallets = useWallets();
  const settings = useSettings();
  const remaining = state.remainingMinor;

  const [amount, setAmount] = useState<Minor | null>(remaining > 0 ? remaining : null);
  const [walletPick, setWalletPick] = useState<string | null>(null);
  const [date, setDate] = useState<IsoDate>(() => todayLocal());
  const [note, setNote] = useState('');
  const [overpayConfirmed, setOverpayConfirmed] = useState(false);
  // Курс займа неизвестен (старый долг «на бумаге»): можно ввести его необязательно — тогда покажем курсовую разницу
  const [loanText, setLoanText] = useState('');
  const loanMissing = debt.currency !== base && (debt.loanFxRate ?? null) === null && state.issuedMinor < state.principalMinor;
  const [errors, setErrors] = useState<PaymentFormErrors & { form?: string; rate?: string; cross?: string; loan?: string }>({});
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const txId = useRef(newId());
  const [today] = useState(() => todayLocal());
  const upcoming = useUpcoming(PLANNED_AHEAD_DAYS, { today });
  // непроведённая дата плана этого долга, ближайшая к дате платежа (при равенстве — более ранняя): за неё платёж и засчитывается.
  // Старые даты (например, прошедшие, пока план стоял) остаются в «Просроченных» — решать по ним человеку.
  const distance = (d: IsoDate) => Math.abs(daysBetween(d, date));
  const planned =
    upcoming
      ?.filter((i) => !i.alreadyExists && isLivePlanOf(i.rule, debt))
      .sort((a, b) => distance(a.date) - distance(b.date) || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))[0] ?? null;
  const [markPlanned, setMarkPlanned] = useState(true);

  const pop = usePopularity();
  const candidates = wallets ?? [];
  const sameCurrency = candidates.filter((w) => w.currency === debt.currency);
  const defaultWalletId = settings?.defaultWalletId ?? null;
  // по умолчанию — кошелёк валюты долга (как раньше); нет такого — любой, платёж пересчитается по курсу
  const walletId =
    candidates.find((w) => w.id === walletPick)?.id ??
    sameCurrency.find((w) => w.id === defaultWalletId)?.id ??
    sameCurrency[0]?.id ??
    candidates.find((w) => w.id === defaultWalletId)?.id ??
    candidates[0]?.id ??
    null;
  const wallet = candidates.find((w) => w.id === walletId);
  const cross = wallet !== undefined && wallet.currency !== debt.currency;
  const walletChips = pop ? rankWallets(candidates, pop) : candidates;
  const fx = useWalletFx(wallet?.currency, base);
  // сумма платежа (в валюте долга) живёт в amount; crossFx держит копию, чтобы пересчитывать списание по курсу
  const crossFx = useCrossFx(debt.currency, wallet, amount);
  const changeAmount = (v: Minor | null) => {
    setAmount(v);
    crossFx.edit({ field: 'debt', minor: v });
    setOverpayConfirmed(false);
    clear('amount', 'overpay', 'form', 'cross');
  };

  if (wallets === undefined || settings === undefined || pop === undefined) return null;

  const over = overpayOf(amount, remaining);
  const clear = (...keys: (keyof typeof errors)[]) =>
    setErrors((e) => {
      const next = { ...e };
      for (const k of keys) delete next[k];
      return next;
    });

  const save = async () => {
    if (busy.current) return;
    const v = validatePayment({ amountMinor: amount, walletId, date, note, remainingMinor: remaining, openedOn: debt.openedOn, overpayConfirmed });
    if (!v.ok || amount === null || walletId === null) return setErrors(v.errors);
    let loanRate: number | null = null;
    if (loanMissing && loanText.trim() !== '') {
      loanRate = parseRateText(loanText);
      if (loanRate === null) return setErrors({ loan: 'Курс — число больше нуля, например 10,9' });
    }
    const crossResolved = cross ? crossFx.resolve() : null;
    if (crossResolved !== null && !crossResolved.ok) return setErrors({ cross: crossResolved.error });
    if (crossResolved?.ok && crossResolved.debtMinor !== amount) return setErrors({ cross: 'Сумма изменилась: проверьте списание' });
    const walletAmount = crossResolved?.ok ? crossResolved.walletMinor : amount;
    const resolved = fx.resolve();
    if (!resolved.ok) return setErrors({ rate: resolved.error });
    setErrors({});
    busy.current = true;
    setSaving(true);
    try {
      await savePayment(store, {
        debtId: debt.id,
        direction: debt.direction,
        txId: txId.current,
        walletId,
        amountMinor: walletAmount,
        ...(crossResolved?.ok ? { debtAmountMinor: amount } : {}),
        occurredOn: date,
        note,
        ...(resolved.fx ? { fx: resolved.fx } : {}),
      });
      resolved.remember();
      if (crossResolved?.ok) crossResolved.remember();
      if (loanRate !== null) {
        try {
          await saveDebtLoanRate(store, debt.id, { rate: loanRate, base });
        } catch (e) {
          console.error('Курс займа не сохранён (платёж записан):', e);
          toast.error('Платёж записан, но курс займа не сохранился: его можно ввести в правке долга.');
        }
      }
      if (planned !== null && markPlanned) {
        try {
          // повтор безопасен: уже пропущенная дата возвращается как есть
          await store.transactions.skipOccurrence(planned.rule.id, planned.date, {
            note: `${PLAN_PAID_NOTE} ${ruDateShort(date)}`,
            ...(resolved.fx ? { fx: resolved.fx } : {}),
          });
          toast.success(`Платёж записан, плановый за ${longDate(planned.date)} закрыт`);
        } catch (e) {
          console.error('Плановая дата не отмечена (платёж записан):', e);
          toast.error(`Платёж записан, но плановый за ${longDate(planned.date)} не отмечен: пропустите его в «Регулярных платежах».`);
        }
      } else {
        toast.success('Платёж записан');
      }
      onClose();
    } catch (e) {
      if (e instanceof ValidationError) setErrors({ form: e.message });
      else {
        console.error('Не удалось записать платёж:', e);
        setErrors({ form: 'Не удалось записать платёж. Данные не изменены, попробуйте ещё раз.' });
      }
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const left = amount !== null && amount > 0 && over === 0 ? remaining - amount : null;
  const whom = debt.direction === 'lent' ? `${debt.counterparty} вернул вам` : `Вы возвращаете: ${debt.counterparty}`;

  return (
    <Sheet
      open
      onClose={onClose}
      dismissible={!saving}
      title="Платёж по долгу"
      footer={
        <div className="flex flex-col gap-2">
          {errors.form && (
            <p role="alert" className="text-sm font-medium text-danger">
              {errors.form}
            </p>
          )}
          <Button size="lg" fullWidth loading={saving} disabled={candidates.length === 0} onClick={() => void save()}>
            Записать платёж
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-muted">
          {whom}. Остаток долга: <span className="money font-semibold text-text">{formatMinor(remaining, debt.currency)}</span>
        </p>

        {candidates.length === 0 ? (
          <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm font-medium text-warning" role="alert">
            Нет кошельков: платёж записывается с кошелька (в любой валюте — сумма пересчитается по курсу). Создайте кошелёк на экране
            «Кошельки».{' '}
            <Link to="/wallets" className="inline-flex min-h-[44px] items-center font-semibold text-brand">
              Открыть кошельки
            </Link>
          </p>
        ) : (
          <>
            <div className="flex flex-col gap-1">
              <AmountInput
                label="Сумма платежа"
                currency={debt.currency}
                value={amount}
                error={errors.amount}
                tone={debt.direction === 'lent' ? 'income' : 'expense'}
                onChange={changeAmount}
              />
              {left !== null && (
                <p className="text-center text-sm text-muted">После платежа останется {endSentence(formatMinor(left, debt.currency))}</p>
              )}
              {remaining > 0 && amount !== remaining && (
                <Button
                  variant="ghost"
                  className="self-center"
                  onClick={() => changeAmount(remaining)}
                >
                  Подставить весь остаток
                </Button>
              )}
            </div>

            {over > 0 && (
              <div role="group" aria-label="Переплата" className="rounded-xl border border-warning/60 bg-warning/10 p-3">
                <p className="font-semibold text-warning">
                  Платёж больше остатка на <span className="money">{formatMinor(over, debt.currency)}</span>
                </p>
                <label className="flex min-h-[44px] cursor-pointer items-start gap-3 pt-1">
                  <input
                    type="checkbox"
                    checked={overpayConfirmed}
                    onChange={(e) => {
                      setOverpayConfirmed(e.target.checked);
                      clear('overpay');
                    }}
                    className="mt-0.5 h-6 w-6 shrink-0 accent-brand"
                  />
                  <span>Это переплата — записать платёж полностью</span>
                </label>
                {errors.overpay && (
                  <p role="alert" className="mt-1 text-sm font-medium text-danger">
                    {errors.overpay}
                  </p>
                )}
              </div>
            )}

            {planned !== null && (
              <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={markPlanned}
                  onChange={(e) => setMarkPlanned(e.target.checked)}
                  className="mt-0.5 h-6 w-6 shrink-0 accent-brand"
                />
                <span>
                  <span className="block font-medium">Это плановый платёж за {longDate(planned.date)}</span>
                  <span className="block text-sm text-muted">Срок: {relativeText(planned.date, today)}. Отметьте, чтобы план не провёл его ещё раз.</span>
                </span>
              </label>
            )}

            <FieldGroup label={debt.direction === 'lent' ? 'На какой кошелёк' : 'С какого кошелька'} error={errors.wallet}>
              <ChipPicker
                ariaLabel="Кошелёк"
                value={walletId}
                onChange={(id) => {
                  setWalletPick(id);
                  clear('wallet', 'form');
                }}
                options={walletChips.map((w) => ({ value: w.id, label: w.name, icon: w.icon }))}
              />
            </FieldGroup>
            {cross && wallet && (
              <CrossFxFields debtCurrency={debt.currency} walletCurrency={wallet.currency} fx={crossFx} error={errors.cross} hideDebtAmount />
            )}
            <FxNotice
              fx={fx.view}
              amountMinor={cross ? crossFx.state.walletMinor : amount}
              rateText={fx.rateText}
              onRateText={fx.setRateText}
              error={errors.rate}
            />

            {loanMissing && (
              <TextInput
                label={`Курс на момент займа, ${currencyInfo(base).symbol} за 1 ${currencyInfo(debt.currency).symbol}`}
                hint="Необязательно: по нему покажем курсовую разницу"
                value={loanText}
                onChange={(e) => {
                  setLoanText(e.target.value);
                  clear('loan');
                }}
                inputMode="decimal"
                autoComplete="off"
                placeholder="Например, 10,9"
                error={errors.loan}
              />
            )}

            <DayField
              label="Дата платежа"
              value={date}
              onChange={(d) => {
                setDate(d);
                clear('date', 'form');
              }}
              error={errors.date}
            />
            <TextInput
              label="Заметка"
              hint={note.trim().length > NOTE_MAX - 50 ? `${note.trim().length} из ${NOTE_MAX}` : 'Необязательно'}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                clear('note');
              }}
              autoComplete="off"
              enterKeyHint="done"
              error={errors.note}
            />
          </>
        )}
      </div>
    </Sheet>
  );
}
