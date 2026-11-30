import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Spinner } from '@/components/Button';
import { Card } from '@/components/Card';
import { Icon } from '@/components/Icon';
import { useToast } from '@/components/Toast';
import { useStore, useUpcoming, ValidationError, type UpcomingItem } from '@/db';
import type { IsoDate } from '@/domain/types';
import { formatMinor } from '@/domain/money';
import { HomeMoney, useHideAmounts } from '@/features/home/hideAmounts';
import { toastWithUndo } from '@/features/transactions/txActions';
import { useRates } from '@/rates/hooks';
import { needsFx, pickAutoRate } from '@/recurring/fx';
import { viewRule } from '@/recurring/ruleView';
import { itemKey, overdueText, whenText, widgetRows, WIDGET_DAYS } from '@/recurring/upcoming';
import { useToday } from '@/recurring/useToday';
import { PostSheet } from './PostSheet';
import { RuleIcon } from './RuleIcon';
import { useRecurringLookups, type RecurringLookups } from './useRecurringData';

/** Сколько платежей показываем на «Главной»; остальное — по ссылке «Ещё N». */
export const WIDGET_UPCOMING_ROWS = 2;

function WidgetRow({
  item,
  lookups,
  today,
  busy,
  index,
  onPost,
}: {
  item: UpcomingItem;
  lookups: RecurringLookups;
  today: IsoDate;
  busy: boolean;
  index: number;
  onPost: () => void;
}) {
  const v = viewRule(item.rule, lookups.wallets, lookups.categories, lookups.base);
  const when = whenText(item.date, today);
  return (
    <li style={{ '--i': index } as React.CSSProperties} className="pop-spring flex min-h-[56px] items-center gap-3 px-3 py-1">
      <RuleIcon view={v} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold leading-tight text-text">{v.title}</p>
        <p className="truncate text-xs leading-tight">
          {item.status === 'overdue' ? (
            <span className="font-semibold text-danger">{overdueText(item.date, today)}</span>
          ) : (
            <span className={item.status === 'due' ? 'font-semibold text-text' : 'text-muted'}>{when}</span>
          )}
        </p>
      </div>
      <HomeMoney
        minor={v.signedMinor}
        currency={v.currency}
        tone={v.tone}
        sign={v.tone === 'income' ? 'always' : 'auto'}
        className="shrink-0 text-[15px] font-semibold"
      />
      <button
        type="button"
        disabled={busy}
        aria-busy={busy}
        aria-label={`Провести: ${v.title}, ${when}`}
        onClick={onPost}
        className="press -mr-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand hover:bg-brand/20 disabled:opacity-60"
      >
        {busy ? <Spinner size={18} /> : <Icon name="check" size={22} />}
      </button>
    </li>
  );
}

/**
 * «Ближайшие платежи» для «Главной»: просроченные и ближайшие 7 дней, до 2 строк (остальное — «Ещё N»), круглая кнопка «Провести».
 * Если курс не нужен — платёж записывается в одно касание; если нужен (кошелёк в чужой валюте) — открывается окно, где его
 * можно ввести. Нет платежей — виджет ничего не рисует.
 */
export default function UpcomingWidget() {
  const store = useStore();
  const toast = useToast();
  const { hidden } = useHideAmounts();
  const { getRate } = useRates();
  const today = useToday();
  const items = useUpcoming(WIDGET_DAYS, { today });
  const lookups = useRecurringLookups();
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(new Set());
  const busyRef = useRef(new Set<string>());
  const [posting, setPosting] = useState<{ ruleId: string; date: IsoDate } | null>(null);

  if (!items || !lookups) return null;
  const { rows, more } = widgetRows(items, today, WIDGET_UPCOMING_ROWS);
  if (rows.length === 0) return null;

  const post = async (item: UpcomingItem) => {
    const key = itemKey(item);
    if (busyRef.current.has(key)) return;
    // План в валюте долга с кошельком другой валюты: сколько спишется, зависит от курса, — в одно касание не проводим, а показываем окно
    if (item.rule.debtAmountMinor != null) {
      setPosting({ ruleId: item.rule.id, date: item.date });
      return;
    }
    const wallet = lookups.wallets.get(item.rule.walletId);
    const toWallet = item.rule.toWalletId === null ? undefined : lookups.wallets.get(item.rule.toWalletId);
    let fx: { rate: number; source: string } | undefined;
    if (wallet && needsFx(item.rule, wallet, toWallet, lookups.base)) {
      // Курс нужен: в одно касание можно, только если он надёжный (свежий или «Свой курс»). Иначе — окно, где курс виден и его можно ввести.
      const pick = pickAutoRate(getRate(wallet.currency, lookups.base));
      if (!pick.ok) {
        setPosting({ ruleId: item.rule.id, date: item.date });
        return;
      }
      fx = pick.fx;
    }
    busyRef.current.add(key);
    setBusyKeys(new Set(busyRef.current));
    try {
      // Просроченный платёж оплачивают сегодня, а не в день по расписанию: иначе операция попала бы в прошлый день, а то и месяц
      // (как и в окне «Провести», где дата оплаты по умолчанию — сегодня).
      const tx = await store.transactions.createFromRule(item.rule.id, item.date, {
        fitToDebt: true,
        ...(item.date < today ? { occurredOn: today } : {}),
        ...(fx ? { fx } : {}),
      });
      const v = viewRule(item.rule, lookups.wallets, lookups.categories, lookups.base);
      if (tx.deletedAt !== null) {
        toast.error('Этот платёж уже пропущен или удалён. Верните его в разделе «Регулярные платежи».');
      } else {
        // последний платёж по плану записан на остаток долга, а не на всю сумму плана — сумма должна быть видна
        const onRemainder = item.rule.debtId !== null && tx.amountMinor < item.rule.amountMinor;
        const message = onRemainder
          ? hidden
            ? `Платёж проведён на остаток долга: ${v.title}`
            : `Проведено ${formatMinor(tx.amountMinor, v.currency)} — остаток долга: ${v.title}`
          : `Платёж проведён: ${v.title}`;
        // Одним касанием можно провести не то: даём время опомниться. Отмена удаляет операцию, а дата по расписанию остаётся
        // «пропущенной»: оттуда её можно вернуть («Регулярные платежи → Пропущенные»).
        toastWithUndo(
          toast,
          message,
          () => store.transactions.softDelete(tx.id),
          'Платёж отменён. Вернуть его можно в «Регулярных платежах», в «Пропущенных»',
        );
      }
    } catch (e) {
      if (e instanceof ValidationError) toast.error(e.message);
      else {
        console.error('Не удалось провести платёж:', e);
        toast.error('Не удалось провести платёж. Данные не изменены — попробуйте ещё раз.');
      }
    } finally {
      busyRef.current.delete(key);
      setBusyKeys(new Set(busyRef.current));
    }
  };

  const postingRule = posting ? items.find((i) => i.rule.id === posting.ruleId)?.rule : undefined;

  return (
    <section aria-labelledby="home-upcoming">
      <div className="-mb-1 -mt-1 flex items-center justify-between gap-3 px-1">
        <h2 id="home-upcoming" className="section-title">
          Ближайшие платежи
        </h2>
        <Link to="/recurring" className="inline-flex min-h-[44px] shrink-0 items-center text-base font-semibold text-brand">
          Все платежи
        </Link>
      </div>
      <Card padding="none">
        <ul className="divide-y divide-border">
          {rows.map((item, i) => (
            <WidgetRow
              key={itemKey(item)}
              item={item}
              lookups={lookups}
              today={today}
              busy={busyKeys.has(itemKey(item))}
              index={i}
              onPost={() => void post(item)}
            />
          ))}
        </ul>
        {more > 0 && (
          <Link
            to="/recurring"
            className="flex min-h-[44px] items-center justify-center border-t border-border px-4 text-base font-semibold text-brand"
          >
            Ещё {more}
          </Link>
        )}
      </Card>
      {posting && postingRule && (
        <PostSheet rule={postingRule} date={posting.date} today={today} lookups={lookups} onClose={() => setPosting(null)} />
      )}
    </section>
  );
}
