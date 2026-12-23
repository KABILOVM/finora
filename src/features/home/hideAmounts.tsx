import { CountUpMoney } from '@/components/CountUpMoney';
import { MoneyText, type MoneyTextProps } from '@/components/MoneyText';
import { Masked, useHideAmounts } from '@/components/hideAmounts';
import type { Minor } from '@/domain/types';

export { HideAmountsProvider, Masked, useHideAmounts } from '@/components/hideAmounts';

/** Сумма на главной: прячется глазом, иначе обычная или «набегающая». override — показать вместо неё другую (см. CountUpMoney). */
export function HomeMoney({ animated = false, override = null, ...props }: MoneyTextProps & { animated?: boolean; override?: Minor | null }) {
  const { hidden } = useHideAmounts();
  if (hidden) return <Masked className={props.className} />;
  return animated ? <CountUpMoney {...props} override={override} /> : <MoneyText {...props} minor={override ?? props.minor} />;
}
