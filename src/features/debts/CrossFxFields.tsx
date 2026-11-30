import { AmountInput } from '@/components/AmountInput';
import { TextInput } from '@/components/Field';
import { currencyInfo } from '@/domain/currency';
import { FieldGroup } from '@/features/transactions/FieldGroup';
import type { CurrencyCode } from '@/domain/types';
import type { CrossFx } from './useCrossFx';

export interface CrossFxFieldsProps {
  debtCurrency: CurrencyCode;
  walletCurrency: CurrencyCode;
  fx: CrossFx;
  /** Ошибка поля «Курс» (например, «Курс — число больше нуля»). */
  error?: string | null;
  autoFocus?: boolean;
  /** Сумма в валюте долга уже введена выше на экране (главное поле): показываем только списание и курс. */
  hideDebtAmount?: boolean;
}

/** Мельче крупной суммы: это поля внутри формы. */
const SMALL = '[&_.money]:!text-3xl';
const WARN = 'text-sm font-medium text-warning';

/**
 * Три поля платежа с кошелька в другой валюте: сколько погашается в валюте долга, сколько спишется с кошелька и курс. Любое из них
 * можно править: остальные пересчитываются по правилам crossFx.ts (сумма в валюте долга — якорь).
 */
export function CrossFxFields({ debtCurrency, walletCurrency, fx, error, autoFocus = false, hideDebtAmount = false }: CrossFxFieldsProps) {
  const debtSymbol = currencyInfo(debtCurrency).symbol;
  const walletSymbol = currencyInfo(walletCurrency).symbol;
  return (
    <div className="flex flex-col gap-3" data-testid="cross-fx">
      {!hideDebtAmount && (
        <FieldGroup label={`Сумма в ${debtSymbol}`} hint="сколько долга гасится">
          <AmountInput
            currency={debtCurrency}
            value={fx.state.debtMinor}
            onChange={(minor) => fx.edit({ field: 'debt', minor })}
            label={`Сумма в ${debtSymbol}`}
            showKeypad={false}
            autoFocus={autoFocus}
            className={SMALL}
          />
        </FieldGroup>
      )}
      <FieldGroup label={`Спишется, ${walletSymbol}`} hint="с кошелька">
        <AmountInput
          currency={walletCurrency}
          value={fx.state.walletMinor}
          onChange={(minor) => fx.edit({ field: 'wallet', minor })}
          label={`Спишется, ${walletSymbol}`}
          showKeypad={false}
          className={SMALL}
        />
      </FieldGroup>
      <TextInput
        label={`Курс: сколько ${walletSymbol} за 1 ${debtSymbol}`}
        value={fx.rateText}
        onChange={(e) => fx.setRateText(e.target.value)}
        inputMode="decimal"
        autoComplete="off"
        placeholder="Например, 10,9"
        error={error}
      />
      {fx.rateStatus === 'missing' && (
        <p className={WARN}>
          Курса {debtSymbol} → {walletSymbol} пока нет (возможно, не было интернета). Введите курс или сумму списания — курс запомнится.
        </p>
      )}
      {fx.rateStatus === 'stale' && <p className={WARN}>Курс устарел: сумма списания может быть неточной. Поправьте курс или сумму, если платили по другому.</p>}
      {fx.rateStatus === 'entered' && <p className="text-sm text-muted">Подставлен курс, который вы вводили раньше. Его можно поправить.</p>}
    </div>
  );
}
