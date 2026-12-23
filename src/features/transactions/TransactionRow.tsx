import { useEffect, useRef } from 'react';
import { CLAUDE_DEVICE_ID } from '@/features/claude/apiKeys';
import { Glyph } from '@/components/Glyph';
import { Icon } from '@/components/Icon';
import { Badge } from '@/components/Badge';
import { ListRow } from '@/components/ListRow';
import { MoneyText } from '@/components/MoneyText';
import type { Category, LocalRow, Transaction, Wallet } from '@/domain/types';
import { TxTags } from '@/features/debts/TxTags';
import { cn } from '@/lib/cn';
import { useIsFresh } from './savedTx';
import { describeTx } from './txDisplay';

export interface TransactionRowProps {
  tx: LocalRow<Transaction>;
  wallets: ReadonlyMap<string, Wallet>;
  categories: ReadonlyMap<string, Category>;
  /** Метку «ждёт отправки» показываем, только если синхронизация вообще включена: в локальном режиме отправлять нечего. */
  syncEnabled: boolean;
  onOpen: (id: string) => void;
  /** true — суммы скрыты (режим «скрыть суммы» на «Главной»). */
  maskAmounts?: boolean;
  /**
   * Режим выделения (список «Операции»): строка становится переключателем, на значке — отметка, выбранная строка подсвечена.
   * Нажатие при этом вызывает onOpen — страница сама решает, что оно значит (открыть правку или переключить выделение).
   */
  selection?: { selected: boolean };
}

/**
 * Строка операции: значок категории, название, кошелёк и заметка, сумма цветом, метки синхронизации.
 * Операция по долгу несёт метку «Долг: <имя>», операция по расписанию — «Регулярный платёж».
 * Только что внесённая операция (savedTx.ts) на несколько секунд подсвечена, и список прокручивается к ней: видно, куда она попала.
 */

/** Пауза перед прокруткой к новой строке: окно «Новая операция» к этому времени закрылось и не держит страницу. */
const SCROLL_DELAY_MS = 350;

export function TransactionRow({ tx, wallets, categories, syncEnabled, onOpen, maskAmounts = false, selection }: TransactionRowProps) {
  const v = describeTx(tx, wallets, categories);
  const rejected = tx.syncError !== null;
  const waiting = !rejected && syncEnabled && tx.dirty === 1;
  const linked = Boolean(tx.debtId) || Boolean(tx.recurringRuleId);
  // у движения денег по долгу категории нет по замыслу: «Без категории» звучало бы как недоделка
  const title = tx.debtId && tx.kind !== 'transfer' && tx.categoryId === null ? 'Долг' : v.title;
  const fromClaude = tx.deviceId === CLAUDE_DEVICE_ID;
  const fresh = useIsFresh(tx.id);
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!fresh) return undefined;
    const timer = setTimeout(() => {
      const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      // «nearest»: строку, которая и так видна, никуда не двигаем
      rowRef.current?.scrollIntoView?.({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
    }, SCROLL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [fresh]);
  return (
    // отступы прокрутки: строка не прячется под шапку сверху, а снизу — под панель разделов и тост «Сохранено» над ней
    <div ref={rowRef} data-fresh={fresh || undefined} className={cn('scroll-mb-48 scroll-mt-24 transition-colors duration-1000', fresh && 'bg-brand/15')}>
      <ListRow
        onClick={() => onOpen(tx.id)}
        {...(selection ? { pressed: selection.selected, className: selection.selected ? 'bg-brand/10' : '' } : {})}
        leading={
          <span className="relative inline-flex">
            <Glyph value={v.icon} color={v.color ?? undefined} size={40} />
            {selection && (
              <span
                aria-hidden="true"
                className={cn(
                  'absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-surface',
                  selection.selected ? 'bg-brand text-white' : 'bg-border',
                )}
              >
                {selection.selected && <Icon name="check" size={12} />}
              </span>
            )}
          </span>
        }
        title={title}
        subtitle={
          linked || fromClaude ? (
            <>
              {v.subtitle && <span className="block truncate">{v.subtitle}</span>}
              {fromClaude && <span className="block text-xs font-medium text-brand">от Claude</span>}
              {linked && <TxTags tx={tx} />}
            </>
          ) : (
            v.subtitle || undefined
          )
        }
        trailing={
          <div className="flex flex-col items-end gap-0.5">
            {maskAmounts ? (
              <span className="money text-base font-semibold text-muted" aria-label="Сумма скрыта">
                ••••
              </span>
            ) : (
              <MoneyText
                minor={v.signedMinor}
                currency={v.currency}
                tone={v.tone}
                sign={v.tone === 'income' ? 'always' : 'auto'}
                className="text-base font-semibold"
              />
            )}
            {v.second && !maskAmounts && <span className="money text-xs text-muted">{v.second}</span>}
            {rejected && <Badge tone="danger">не принято сервером</Badge>}
            {waiting && <span className="text-xs text-muted">ждёт отправки</span>}
          </div>
        }
      />
    </div>
  );
}
