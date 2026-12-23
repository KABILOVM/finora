import type { Minor } from '@/domain/types';
import { MoneyText, type MoneyTextProps } from './MoneyText';
import { useCountUp } from './useCountUp';

/**
 * Сумма, которая плавно «набегает» до нового значения. Живёт отдельным маленьким компонентом: покадровая перерисовка касается
 * только этого числа, а не всей карточки вокруг. Без движения (тесты, «уменьшить движение») сразу показывает итоговое значение.
 * override — показать вместо неё другую сумму сразу, без набегания (день под пальцем на графике); сама сумма при этом не сбрасывается
 * и после не набегает от нуля.
 */
export function CountUpMoney({ minor, override = null, ...rest }: MoneyTextProps & { override?: Minor | null }) {
  const shown = useCountUp(Number.isSafeInteger(minor) ? minor : 0);
  return <MoneyText minor={override ?? (Number.isSafeInteger(minor) ? shown : minor)} {...rest} />;
}
