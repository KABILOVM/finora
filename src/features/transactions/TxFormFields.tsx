import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AmountInput } from '@/components/AmountInput';
import type { KeypadKey } from '@/components/Keypad';
import { Button } from '@/components/Button';
import { Floating, useDismiss } from '@/components/Floating';
import { Icon } from '@/components/Icon';
import { isOpKey } from '@/components/amountExpr';
import { cn } from '@/lib/cn';
import { canAutoFocusText, isCoarsePointer } from '@/lib/pointer';
import type { ChipOption } from '@/components/ChipPicker';
import { TextInput } from '@/components/Field';
import { Segmented, type SegmentOption } from '@/components/Segmented';
import type { LocalRow, Minor, TxKind, UUID, Wallet } from '@/domain/types';
import { ContextRow, type CategoryState } from './ContextRow';
import { FeeField, applyPctKey } from './FeeField';
import { ForeignAmountField } from './ForeignAmountField';
import { FxNotice } from './FxNotice';
import type { KnownTag } from './knownTags';
import { NoteSuggestions, type NoteChoice } from './NoteSuggestions';
import { NoteTags } from './NoteTags';
import { noteTagChips, pickTag, tagPartial } from './noteTags';
import { ReceivedField } from './ReceivedField';
import { NO_FEE, NOTE_MAX } from './txForm';
import type { TxFormController } from './useTxFormController';

const KINDS: readonly SegmentOption<TxKind>[] = [
  { value: 'expense', label: 'Расход', tone: 'expense' },
  { value: 'income', label: 'Доход', tone: 'income' },
  { value: 'transfer', label: 'Перевод', tone: 'brand' },
];

/**
 * Невысокий экран (iPhone в Safari с панелями): клавиши и поле суммы чуть компактнее, чтобы цифры и категории помещались
 * без прокрутки. Цифры не ниже 44 px — это минимум для касания; знаки действий 44 px, а в окнах ≤ 700 px — 40 px (иначе форма не помещается). Диапазоны высоты не пересекаются.
 * Правила касаются только клавиатуры ([data-pad], [data-op]) и рамки суммы ([data-amount-card]): всплывающая над суммой
 * комиссия живёт внутри того же AmountInput, и её поле и кнопки не должны меняться. Шрифт суммы уменьшает сам AmountInput (compact).
 */
const COMPACT_KEYPAD =
  '[@media(min-height:701px)_and_(max-height:830px)]:[&_[data-pad]_button]:!min-h-[46px] ' +
  '[@media(min-height:701px)_and_(max-height:830px)]:[&_[data-amount-card]_.items-baseline]:!py-1 [@media(min-height:701px)_and_(max-height:830px)]:!gap-3 ' +
  '[@media(max-height:700px)]:[&_[data-pad]_button]:!min-h-[44px] [@media(max-height:700px)]:[&_[data-op]]:!h-10 [@media(max-height:700px)]:!gap-1 ' +
  '[@media(max-height:700px)]:[&_[data-amount-card]_.items-baseline]:!py-0';

export interface TxFormFieldsProps {
  c: TxFormController;
  /** Кошельки для выбора (в правке — вместе с текущим архивным). */
  wallets: readonly LocalRow<Wallet>[];
  /** Категории нужного вида, уже упорядоченные: самые частые первыми. */
  categories: readonly ChipOption[];
  /** Новая операция: частые категории полоской над суммой (см. QuickCategories); в правке полоски нет. */
  quickCategories?: readonly ChipOption[];
  /** Кнопка справа от переключателя вида (например, «Продиктовать операции»): не удлиняет форму. */
  kindAction?: ReactNode;
  /** Новая операция: что сказано про категорию (см. ContextRow). */
  categoryState?: CategoryState;
  onCategorySkip?: () => void;
  /** Enter в поле суммы сохраняет операцию; Ctrl/⌘+Enter — сохраняет и открывает новую (more). */
  onSubmit?: (more: boolean) => void;
  /** Новая операция: плитка «В шаблон» в панели категорий; нет — плитки нет. */
  onSaveTemplate?: () => void;
  /** Новая операция: похожие записи для набираемой заметки (под полем заметки) и что делать при нажатии. */
  noteSuggestions?: readonly NoteChoice[];
  onPickNote?: (key: string) => void;
  /** Метки, что уже встречались в заметках: полоса чипов под полем заметки (нажал — метка добавилась или убралась). Нет меток — полосы нет. */
  noteTags?: readonly KnownTag[];
  /** Новая операция: кнопка «Что куплено» у поля суммы (только у расхода в «Продуктах»); нет — кнопки нет. */
  onOpenPurchases?: () => void;
  /** Сколько продуктов уже внесено в «Что куплено»: точка на кнопке. */
  purchasesCount?: number;
  /** Сумма считается по продуктам «Что куплено»: набирать её нельзя, комиссии нет; вместо клавиатуры — эта сводка. */
  amountLocked?: boolean;
  purchasesSummary?: ReactNode;
  /** Новая операция: остатки кошельков — на плитке счёта видно, сколько там сейчас и сколько останется. */
  balances?: ReadonlyMap<UUID, Minor> | undefined;
}

/** Круглая кнопка у края суммы (комиссия слева, заметка справа). */
function SideButton({
  label,
  active,
  dot,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  dot?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-expanded={active}
      data-side=""
      onClick={onClick}
      className={cn(
        'tap-44 relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors',
        active ? 'border-brand bg-brand/10 text-brand' : 'border-border bg-surface text-muted hover:bg-surface-2',
      )}
    >
      {children}
      {dot && <span aria-hidden="true" className="absolute right-2 top-2 h-2 w-2 rounded-full bg-brand" />}
    </button>
  );
}

/** Поля операции: вид, сумма, категория или перевод, кошелёк, дата, заметка. Состояние — в контроллере. */
export function TxFormFields({ c, wallets, categories, quickCategories, kindAction, categoryState, onCategorySkip, onSubmit, onSaveTemplate, noteSuggestions, onPickNote, noteTags, onOpenPurchases, purchasesCount = 0, amountLocked = false, purchasesSummary, balances }: TxFormFieldsProps) {
  const { form, errors } = c;
  const isTransfer = form.kind === 'transfer';
  const noteLength = form.note.trim().length;
  const tagChips = noteTags && noteTags.length > 0 ? noteTagChips(noteTags, form.note) : null;
  const hasTagChips = tagChips !== null && tagChips.items.length > 0;
  // Пока в конце заметки метка или её начало, человек расставляет метки: полоса меток главнее «Похожих записей» (заметка вроде «#Самарканд»
  // совпала бы с прошлыми и вытеснила чипы, вторую метку не отметить). Иначе подсказки по тексту идут первыми, а метки — когда подсказок нет.
  const tagsFirst = hasTagChips && tagPartial(form.note) !== null;
  // Комиссия и заметка живут во всплывающих панелях над суммой: в форме не появляется ни новых полей, ни прокрутки
  const [noteOpen, setNoteOpen] = useState(false);
  const showNote = noteOpen || !!errors.note;
  const [feePanel, setFeePanel] = useState(false);
  // Комиссия: у расхода (новый) и у перевода в одной валюте; у перевода между валютами сумма зачисления задаётся курсом
  const feeAvailable = (form.kind === 'expense' && !c.editing && !amountLocked) || (isTransfer && c.received?.mode === 'fee');
  const feeShown = feeAvailable && ((feePanel && form.feeOpen) || !!errors.fee);
  const hasFee = feeAvailable && form.feeOpen && c.fee.minor !== null && c.fee.minor > 0;

  const closeFee = () => {
    setFeePanel(false);
    // пустую комиссию не оставляем: иначе она тихо останется «включённой»
    if (form.feeOpen && !hasFee && !errors.fee) c.set({ ...NO_FEE });
  };
  const removeFee = () => {
    setFeePanel(false);
    c.set({ ...NO_FEE });
  };
  const toggleFee = () => {
    if (feeShown) return closeFee();
    setNoteOpen(false);
    if (!form.feeOpen) c.set({ feeOpen: true });
    setFeePanel(true);
  };
  const toggleNote = () => {
    if (showNote) return setNoteOpen(false);
    if (feeShown) closeFee();
    setNoteOpen(true);
  };
  // Тап мимо закрывает панель; клавиатура суммы и сама сумма «свои»: тапы по ним панель не закрывают
  const amountBoxRef = useRef<HTMLDivElement>(null);
  const focusAmount = () => amountBoxRef.current?.querySelector<HTMLInputElement>('input.money')?.focus({ preventScroll: true });
  useDismiss(feeShown && !errors.fee, closeFee, amountBoxRef);
  useDismiss(noteOpen && !errors.note, () => setNoteOpen(false), amountBoxRef);

  // Процент комиссии вводится той же экранной клавиатурой, что и сумма: куда печатает клавиатура, показывает рамка поля.
  const [target, setTarget] = useState<'amount' | 'fee'>('amount');
  const percentOpen = feeShown && form.feeMode === 'percent';
  // Поле комиссии (и сумма, и процент) при открытии получает экранную клавиатуру; к основной сумме возвращает нажатие на неё.
  useEffect(() => setTarget(feeShown ? 'fee' : 'amount'), [feeShown, form.feeMode]);
  // На телефоне комиссию печатает экранная клавиатура; на компьютере остаётся физическая, а экранные клавиши — для суммы.
  const [coarse] = useState(isCoarsePointer);
  const feeTyping = coarse && feeShown && target === 'fee';
  // Сумму комиссии клавиши печатают прямо в её поле: черновик («2,» или «2,0») живёт там, а не собирается заново из числа
  const feeKeyRef = useRef<((key: KeypadKey) => void) | null>(null);
  const feeKey = (key: KeypadKey): boolean => {
    if (!feeTyping) return false;
    if (isOpKey(key) || key === '=') return true;
    if (percentOpen) c.set({ feePct: applyPctKey(form.feePct, key) });
    else feeKeyRef.current?.(key);
    return true;
  };

  return (
    <div className="flex flex-col gap-3 md:[@media(min-height:861px)]:gap-5 [@media(max-height:790px)]:!gap-2">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Segmented
            ariaLabel="Вид операции"
            options={KINDS}
            value={form.kind}
            onChange={c.setKind}
            disabled={c.kindLocked}
            className="min-w-0 flex-1"
          />
          {kindAction}
        </div>
        {c.kindLocked && (
          <p className="text-xs text-muted">Вид операции по долгу не меняется: удалите её и запишите заново со страницы долга.</p>
        )}
      </div>

      {/* Кошелёк и дата видны над клавиатурой: человек всегда знает, куда запишется операция */}
      <div className="flex flex-col gap-3 [@media(max-height:790px)]:gap-2">
        <ContextRow
          c={c}
          wallets={wallets}
          categories={isTransfer ? [] : categories}
          {...(quickCategories ? { quickCategories } : {})}
          categoryState={categoryState}
          onCategorySkip={onCategorySkip}
          onPicked={focusAmount}
          onSaveTemplate={onSaveTemplate}
          balances={balances}
        />
        <FxNotice
          fx={c.fx}
          amountMinor={form.amountMinor}
          rateText={form.rateText}
          onRateText={(rateText) => c.set({ rateText })}
          error={errors.rate}
        />
      </div>

      {/* Комиссия и заметка — за кнопками по краям суммы и всплывают поверх формы */}
      <div ref={amountBoxRef}>
        <AmountInput
          currency={c.currency}
          value={form.amountMinor}
          onChange={(v) => c.set({ amountMinor: v })}
          label={isTransfer ? 'Сумма списания' : 'Сумма'}
          tone={form.kind === 'expense' ? 'expense' : form.kind === 'income' ? 'income' : 'neutral'}
          error={errors.amount}
          className={COMPACT_KEYPAD}
          compact
          calculator
          locked={amountLocked}
          wideSides={!!onOpenPurchases}
          autoFocus
          onSubmit={feeTyping ? undefined : onSubmit}
          start={
            feeAvailable ? (
              <SideButton label="Комиссия" active={feeShown || hasFee} onClick={toggleFee} dot={hasFee && !feeShown}>
                <span className="text-lg font-bold">%</span>
              </SideButton>
            ) : undefined
          }
          end={
            <div className="flex items-center gap-1">
              {onOpenPurchases && (
                <SideButton label="Что куплено" active={purchasesCount > 0} onClick={onOpenPurchases} dot={purchasesCount > 0}>
                  <Icon name="cart" size={20} />
                </SideButton>
              )}
              <SideButton label="Заметка" active={showNote} onClick={toggleNote} dot={form.note !== '' && !showNote}>
                <Icon name="edit" size={20} />
              </SideButton>
            </div>
          }
          overlay={
            feeShown ? (
              <Floating side="above">
                <FeeField c={c} active={feeTyping} onActivate={() => setTarget('fee')} onRemove={removeFee} keyRef={feeKeyRef} />
              </Floating>
            ) : showNote ? (
              <Floating side="above">
                <div className="flex flex-col gap-2 p-1">
                  <TextInput
                    label="Заметка"
                    hint={noteLength > NOTE_MAX - 50 && noteLength <= NOTE_MAX ? `${noteLength} из ${NOTE_MAX}` : undefined}
                    value={form.note}
                    onChange={(e) => c.set({ note: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        setNoteOpen(false);
                      }
                    }}
                    autoComplete="off"
                    enterKeyHint="done"
                    autoFocus={canAutoFocusText()}
                    placeholder="Например, хлеб и молоко"
                    error={errors.note}
                  />
                  {noteSuggestions && noteSuggestions.length > 0 && onPickNote && !tagsFirst ? (
                    // Подсказки занимают место «Готово» (такой же высоты): панель не растёт. Закрыть — Enter, тап мимо или Esc.
                    <NoteSuggestions
                      items={noteSuggestions}
                      onPick={(key) => {
                        setNoteOpen(false);
                        onPickNote(key);
                        focusAmount();
                      }}
                    />
                  ) : hasTagChips && tagChips !== null ? (
                    // Метки тоже занимают место «Готово»; панель остаётся открытой, чтобы можно было отметить несколько.
                    <NoteTags chips={tagChips} note={form.note} onPick={(tag) => c.set({ note: pickTag(form.note, tag, tagChips.mode) })} />
                  ) : (
                    <Button size="md" fullWidth onClick={() => setNoteOpen(false)}>
                      Готово
                    </Button>
                  )}
                </div>
              </Floating>
            ) : undefined
          }
          active={feeTyping ? false : undefined}
          onActivate={() => setTarget('amount')}
          onKeyIntercept={feeKey}
        />
      </div>

      {amountLocked && purchasesSummary}

      <ForeignAmountField c={c} />

      {isTransfer && c.received && c.received.mode === 'cross' && (
        <ReceivedField
          view={c.received}
          onChange={(v) => c.set({ toAmountOverride: v })}
          onUseSuggested={() => c.set({ toAmountOverride: undefined })}
          error={errors.toAmount}
        />
      )}
    </div>
  );
}
