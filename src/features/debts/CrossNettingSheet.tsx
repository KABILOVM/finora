import { useMemo, useRef, useState } from 'react';
import { Button } from '@/components/Button';
import { ChipPicker } from '@/components/ChipPicker';
import { Sheet } from '@/components/Sheet';
import { TextInput } from '@/components/Field';
import { useToast } from '@/components/Toast';
import { newId, useSettings, useStore, useWallets, ValidationError } from '@/db';
import { currencyInfo } from '@/domain/currency';
import { planCrossNetting } from '@/domain/debtFx';
import { formatMinor } from '@/domain/money';
import type { CurrencyCode, IsoDate } from '@/domain/types';
import { FieldGroup } from '@/features/transactions/FieldGroup';
import { FxNotice } from '@/features/transactions/FxNotice';
import { rankWallets, usePopularity } from '@/features/transactions/popularity';
import { toastWithUndo } from '@/features/transactions/txActions';
import { endSentence } from '@/features/transactions/txDisplay';
import { formatRate, parseRateText } from '@/features/transactions/txForm';
import { useRateService, useRates } from '@/rates/hooks';
import { todayLocal } from '@/lib/dates';
import { NETTING_NOTE, saveCrossNetting, undoNetting } from './debtActions';
import { validateNetting, type NettingFormErrors } from './debtForm';
import type { DebtItem } from './debtSummary';
import { DIRECTION_LABEL, ruDateShort } from './debtText';
import { DayField } from './DebtDates';
import { useWalletFx } from './useWalletFx';

export interface CrossNettingSheetProps {
  /** Открытый долг «мне должны» и открытый долг «я должен» одного человека в разных валютах (оба с остатком). */
  lent: DebtItem;
  borrowed: DebtItem;
  base: CurrencyCode;
  onClose: () => void;
}

/**
 * Взаимозачёт долгов в разных валютах: мне должны $100, я должен 1 000 с. Меньшая сторона (по курсу) гасится целиком, большая
 * уменьшается на эквивалент. Через один кошелёк в валюте одного из долгов: два платежа на одну сумму кошелька, деньги на нём не
 * меняются. Курс по умолчанию — из сервиса курсов, его можно поправить.
 */
export function CrossNettingSheet({ lent, borrowed, base, onClose }: CrossNettingSheetProps) {
  const store = useStore();
  const toast = useToast();
  const wallets = useWallets();
  const settings = useSettings();
  const pop = usePopularity();
  const { getRate } = useRates();
  const rateService = useRateService();
  const lentCur = lent.debt.currency;
  const borrowedCur = borrowed.debt.currency;
  const lookup = getRate(lentCur, borrowedCur);

  const [walletPick, setWalletPick] = useState<string | null>(null);
  const [date, setDate] = useState<IsoDate>(() => todayLocal());
  const [rateText, setRateText] = useState<string | null>(null);
  const [errors, setErrors] = useState<NettingFormErrors & { form?: string; rate?: string; cross?: string }>({});
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const txIds = useRef({ lentTxId: newId(), borrowedTxId: newId() });

  const candidates = (wallets ?? []).filter((w) => w.currency === lentCur || w.currency === borrowedCur);
  const defaultWalletId = settings?.defaultWalletId ?? null;
  const walletId =
    candidates.find((w) => w.id === walletPick)?.id ?? candidates.find((w) => w.id === defaultWalletId)?.id ?? candidates[0]?.id ?? null;
  const wallet = candidates.find((w) => w.id === walletId);
  const walletChips = pop ? rankWallets(candidates, pop) : candidates;
  const fx = useWalletFx(wallet?.currency, base);

  // курс зачёта: набранный руками, иначе из сервиса (единиц валюты «я должен» за 1 единицу валюты «мне должны»)
  const typedRate = rateText !== null ? parseRateText(rateText) : null;
  const rate = typedRate ?? (rateText === null ? (lookup?.rate ?? null) : null);
  const plan = useMemo(
    () =>
      wallet && rate !== null
        ? planCrossNetting({
            lentRemainingMinor: lent.state?.remainingMinor ?? 0,
            borrowedRemainingMinor: borrowed.state?.remainingMinor ?? 0,
            lentCurrency: lentCur,
            borrowedCurrency: borrowedCur,
            walletCurrency: wallet.currency,
            rate,
          })
        : null,
    [wallet, rate, lent.state, borrowed.state, lentCur, borrowedCur],
  );

  if (wallets === undefined || settings === undefined || pop === undefined) return null;

  const openedOn = lent.debt.openedOn > borrowed.debt.openedOn ? lent.debt.openedOn : borrowed.debt.openedOn;
  const lentLeft = (lent.state?.remainingMinor ?? 0) - (plan?.lentAmountMinor ?? 0);
  const borrowedLeft = (borrowed.state?.remainingMinor ?? 0) - (plan?.borrowedAmountMinor ?? 0);

  const save = async () => {
    if (busy.current) return;
    const v = validateNetting({ walletId, date, openedOn });
    if (!v.ok || walletId === null) return setErrors(v.errors);
    if (rate === null) return setErrors({ cross: rateText !== null && rateText.trim() !== '' ? 'Курс — число больше нуля, например 10,9' : 'Курса пока нет — введите его' });
    if (plan === null) return setErrors({ form: 'Зачитывать нечего: проверьте курс и кошелёк.' });
    const resolved = fx.resolve();
    if (!resolved.ok) return setErrors({ rate: resolved.error });
    setErrors({});
    busy.current = true;
    setSaving(true);
    try {
      const ids = await saveCrossNetting(store, {
        lentDebtId: lent.debt.id,
        borrowedDebtId: borrowed.debt.id,
        walletId,
        occurredOn: date,
        note: NETTING_NOTE,
        lentAmountMinor: plan.lentAmountMinor,
        borrowedAmountMinor: plan.borrowedAmountMinor,
        walletAmountMinor: plan.walletAmountMinor,
        ...txIds.current,
        ...(resolved.fx ? { fx: resolved.fx } : {}),
      });
      resolved.remember();
      // курс, набранный руками там, где его не было, запоминается как запасной
      if (typedRate !== null && (lookup === null || lookup.entered === true)) {
        try {
          rateService.rememberEnteredRate(lentCur, borrowedCur, typedRate);
        } catch (err) {
          console.error('Введённый курс не запомнен (зачёт записан):', err);
        }
      }
      toastWithUndo(
        toast,
        `Взаимозачёт: ${endSentence(`${formatMinor(plan.lentAmountMinor, lentCur)} ↔ ${formatMinor(plan.borrowedAmountMinor, borrowedCur)}`)}`,
        () => undoNetting(store, ids),
        'Взаимозачёт отменён',
      );
      onClose();
    } catch (e) {
      if (e instanceof ValidationError) setErrors({ form: e.message });
      else {
        console.error('Не удалось записать взаимозачёт:', e);
        setErrors({ form: 'Не удалось записать взаимозачёт. Данные не изменены, попробуйте ещё раз.' });
      }
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const line = (it: DebtItem, after: number) => (
    <li key={it.debt.id} className="flex items-baseline justify-between gap-3 rounded-xl bg-surface-2/70 px-3 py-2 text-sm">
      <span className="min-w-0 text-muted">от {ruDateShort(it.debt.openedOn)}</span>{' '}
      <span className="shrink-0">
        <span className="money">{formatMinor(it.state!.remainingMinor, it.debt.currency)}</span>
        <span aria-hidden="true"> → </span>
        <span className="sr-only"> станет </span>
        <span className="money font-semibold">{formatMinor(after, it.debt.currency)}</span>
      </span>
    </li>
  );

  return (
    <Sheet
      open
      onClose={onClose}
      dismissible={!saving}
      title="Взаимозачёт в разных валютах"
      info="Долги в разных валютах зачитываются по курсу: меньшая сторона гасится целиком, большая уменьшается на эквивалент. Деньги в кошельке не изменятся: один платёж придёт, а другой уйдёт на ту же сумму. В доходы и расходы месяца они не попадут."
      footer={
        <div className="flex flex-col gap-2">
          {errors.form && (
            <p role="alert" className="text-sm font-medium text-danger">
              {errors.form}
            </p>
          )}
          <Button size="lg" fullWidth loading={saving} disabled={candidates.length === 0} onClick={() => void save()}>
            Записать зачёт
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-muted">
          Зачёт по курсу. Деньги в кошельках не двигаются.</p>
        {candidates.length === 0 ? (
          <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm font-medium text-warning" role="alert">
            Нужен кошелёк в {lentCur} или в {borrowedCur}: зачёт идёт через него. Создайте кошелёк на экране «Кошельки».
          </p>
        ) : (
          <>
            <FieldGroup label="Через какой кошелёк" error={errors.wallet}>
              <ChipPicker
                ariaLabel="Кошелёк"
                value={walletId}
                onChange={(id) => {
                  setWalletPick(id);
                  setErrors({});
                }}
                options={walletChips.map((w) => ({ value: w.id, label: w.name, icon: w.icon }))}
              />
            </FieldGroup>
            <TextInput
              label={`Курс: сколько ${currencyInfo(borrowedCur).symbol} за 1 ${currencyInfo(lentCur).symbol}`}
              hint={lookup === null && rateText === null ? 'Курса пока нет — введите его' : lookup?.stale ? 'Курс устарел: поправьте, если нужно' : undefined}
              value={rateText ?? (lookup ? formatRate(lookup.rate) : '')}
              onChange={(e) => {
                setRateText(e.target.value);
                setErrors({});
              }}
              inputMode="decimal"
              autoComplete="off"
              placeholder="Например, 10,9"
              error={errors.cross}
            />
            {plan !== null ? (
              <div data-testid="cross-netting-preview" className="flex flex-col gap-3">
                <section aria-label={DIRECTION_LABEL.lent}>
                  <h3 className="mb-1 text-sm font-semibold text-muted">{DIRECTION_LABEL.lent}</h3>
                  <ul className="flex flex-col gap-1">{line(lent, lentLeft)}</ul>
                </section>
                <section aria-label={DIRECTION_LABEL.borrowed}>
                  <h3 className="mb-1 text-sm font-semibold text-muted">{DIRECTION_LABEL.borrowed}</h3>
                  <ul className="flex flex-col gap-1">{line(borrowed, borrowedLeft)}</ul>
                </section>
              </div>
            ) : (
              <p className="text-sm text-muted">Выберите кошелёк и укажите курс — покажем, что станет с долгами.</p>
            )}
            <FxNotice fx={fx.view} amountMinor={plan?.walletAmountMinor ?? null} rateText={fx.rateText} onRateText={fx.setRateText} error={errors.rate} />
            <DayField
              label="Дата зачёта"
              value={date}
              onChange={(d) => {
                setDate(d);
                setErrors({});
              }}
              error={errors.date}
            />
          </>
        )}
      </div>
    </Sheet>
  );
}
