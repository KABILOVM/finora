import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AmountInput } from '@/components/AmountInput';
import { Button } from '@/components/Button';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { Sheet } from '@/components/Sheet';
import { AdjustmentView } from './AdjustmentView';
import { DateChip } from './DateChip';
import { useToast } from '@/components/Toast';
import { useCategories, useSettings, useStore, useWallets } from '@/db';
import { isAdjustment } from '@/domain/adjustment';
import { currencyInfo } from '@/domain/currency';
import { formatMinor } from '@/domain/money';
import type { Category, LocalRow, Minor, Settings, Transaction, Wallet } from '@/domain/types';
import { overpayAfterEdit, type EditOverpay } from '@/features/debts/editOverpay';
import { TxLinkNotice } from '@/features/debts/TxLinkNotice';
import { useDebtTxRole } from '@/features/debts/useDebtTxRole';
import { Receipt } from '@/features/shopping/Receipt';
import { ADD_PATH } from '@/layout/nav';
import { useKnownTags } from './knownTags';
import { rankCategories, rankWallets, usePopularity, type Popularity } from './popularity';
import { useSaveTemplate } from '@/features/templates/useSaveTemplate';
import { prefillOfForm } from './prefill';
import { humanError, toastWithUndo } from './txActions';
import { endSentence } from './txDisplay';
import { changedFields, formFromTx, GENERIC_SAVE_ERROR, isFormDirty } from './txForm';
import { TxFormFields } from './TxFormFields';
import { useCloseDuplicateEntry } from './useCloseDuplicateEntry';
import { buildCategoryOptions } from '@/features/categories/categoryTree';
import { FieldGroup } from './FieldGroup';
import { useScrollToError } from './useScrollToError';
import { tagsOf } from '@/features/trips/trips';
import { useTxFormController } from './useTxFormController';

export interface EditTransactionSheetProps {
  /** id операции (UUID) */
  id: string;
  onClose: () => void;
}

const TITLE = 'Правка операции';

/**
 * Шит правки операции: те же поля, что при вводе, уже заполненные. Удаление — мягкое, с подтверждением и «Отменить».
 * Операции, которой нет или которая удалена, — понятное сообщение и закрытие.
 * Курс старой операции не пересчитывается: это делает репозиторий, форма курс не передаёт, если он не нужен.
 * В базу уходят только поля, которые человек изменил: чужая правка с другого устройства не откатывается.
 */
export default function EditTransactionSheet({ id, onClose }: EditTransactionSheetProps) {
  const store = useStore();
  const toast = useToast();
  const wallets = useWallets({ includeArchived: true });
  const categories = useCategories(undefined, { includeArchived: true });
  const settings = useSettings();
  // Обёртка в объект: «операции нет» (tx: null) отличается от «ещё читается» (undefined)
  const found = useLiveQuery(async () => ({ tx: (await store.db.transactions.get(id)) ?? null }), [store, id]);
  const pop = usePopularity();

  /** true: окно закрываем мы сами (сохранили или удалили) — сообщение «не найдена» не нужно. */
  const closing = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useCloseDuplicateEntry(onClose);

  const gone = found !== undefined && (found.tx === null || found.tx.deletedAt !== null);
  useEffect(() => {
    if (!gone || closing.current) return;
    toast.error('Операция не найдена: возможно, её уже удалили.');
    onCloseRef.current();
    // сообщение показываем один раз — при переходе в состояние «операции нет»
  }, [gone, toast]);

  if (!found || !wallets || !categories || settings === undefined || !pop) return null;

  if (gone) {
    if (closing.current) return null;
    return (
      <Sheet open onClose={onClose} history={false} title={TITLE}>
        <EmptyState
          icon="alert"
          title="Операция не найдена"
          text="Возможно, её уже удалили. Это окно закроется."
          action={<Button onClick={onClose}>Закрыть</Button>}
        />
      </Sheet>
    );
  }
  if (settings === null || found.tx === null) {
    return (
      <Sheet open onClose={onClose} history={false} title={TITLE}>
        <EmptyState icon="cloud" title="Данные ещё загружаются" text="Подождите немного и откройте операцию снова." />
      </Sheet>
    );
  }

  if (isAdjustment(found.tx)) {
    return <AdjustmentView tx={found.tx} wallet={wallets.find((w) => w.id === found.tx!.walletId)} onClose={onClose} closing={closing} />;
  }

  return (
    <EditForm
      key={found.tx.id}
      tx={found.tx}
      wallets={wallets}
      categories={categories}
      settings={settings}
      pop={pop}
      onClose={onClose}
      closing={closing}
    />
  );
}

interface EditFormProps {
  tx: LocalRow<Transaction>;
  wallets: readonly LocalRow<Wallet>[];
  categories: readonly LocalRow<Category>[];
  settings: LocalRow<Settings>;
  pop: Popularity;
  onClose: () => void;
  closing: { current: boolean };
}

function EditForm({ tx, wallets, categories, settings, pop, onClose, closing }: EditFormProps) {
  const store = useStore();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const formRef = useRef<HTMLDivElement>(null);
  // Исходная операция запоминается при открытии: если её тем временем обновит синхронизация, форма не «поплывёт».
  const [orig] = useState(tx);
  const [initial] = useState(() => formFromTx(orig, (wid) => wallets.find((w) => w.id === wid)?.currency));

  // Архивный кошелёк, в котором операция уже лежит, остаётся выбранным; новую операцию в архив внести нельзя
  const selectable = useMemo(
    () => wallets.filter((w) => w.archivedAt === null || w.id === orig.walletId || w.id === orig.toWalletId),
    [wallets, orig],
  );
  // операции из поездки (с меткой в заметке) предлагают «Сумму на чеке в другой валюте»; у остальных она видна, только если уже есть
  const c = useTxFormController({ mode: 'edit', initial, orig, wallets: selectable, allWallets: wallets, base: settings.baseCurrency, foreignAvailable: tagsOf(orig.note).length > 0 });
  const knownTags = useKnownTags();

  const kind = c.form.kind;
  const categoryOptions = useMemo(() => {
    if (kind === 'transfer') return [];
    return buildCategoryOptions(
      rankCategories(
        categories.filter((x) => x.archivedAt === null || x.id === orig.categoryId),
        kind,
        pop,
      ),
      (x) => (x.archivedAt === null ? x.name : `${x.name} (в архиве)`),
    );
  }, [categories, kind, orig.categoryId, pop]);
  const selectableRanked = useMemo(() => rankWallets(selectable, pop), [selectable, pop]);

  useScrollToError(formRef, c.errors);

  const busyRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const debtRole = useDebtTxRole(orig);
  // Кошелёк в другой валюте, чем долг, — нужна сумма в валюте долга (по ней считается остаток долга); в валюте долга её нет и она очищается сама
  const debt = debtRole?.debt ?? null;
  const [debtAmount, setDebtAmount] = useState<Minor | null>(orig.debtAmountMinor ?? null);
  const formWalletCurrency = wallets.find((w) => w.id === c.form.walletId)?.currency;
  const crossDebt = orig.debtId !== null && debt !== null && formWalletCurrency !== undefined && formWalletCurrency !== debt.currency;
  // Платёж с кошелька в другой валюте: пока его переносят на кошелёк в валюте долга, в поле суммы встаёт сумма в валюте долга
  // (операция теперь проходит через кошелёк в этой валюте), а при возврате на прежний кошелёк — прежнее списание. Набранную руками сумму не трогаем.
  const swappedToDebtAmount = useRef(false);
  useEffect(() => {
    if (orig.debtAmountMinor == null || debt === null || formWalletCurrency === undefined) return;
    if (formWalletCurrency === debt.currency && !swappedToDebtAmount.current && c.form.amountMinor === orig.amountMinor) {
      swappedToDebtAmount.current = true;
      c.set({ amountMinor: orig.debtAmountMinor });
    } else if (formWalletCurrency !== debt.currency && swappedToDebtAmount.current) {
      swappedToDebtAmount.current = false;
      if (c.form.amountMinor === orig.debtAmountMinor) c.set({ amountMinor: orig.amountMinor });
    }
  }, [c, debt, formWalletCurrency, orig.amountMinor, orig.debtAmountMinor]);
  // что станет с долгом после удаления: платёж — остаток пересчитается; выдача — сумма долга задана в самом долге
  const debtEffect =
    debtRole?.role === 'payment' || (debtRole === undefined && orig.debtId) // роль ещё читается — как раньше, про остаток
      ? ', в том числе остаток долга'
      : debtRole?.role === 'entry'
        ? '; сумма и остаток долга не изменятся — меняется только кошелёк и «Выдано деньгами»'
        : '';
  // Правка платежа по долгу делает переплату больше: ждём подтверждения (как «Это переплата» в шите платежа)
  const [overpay, setOverpay] = useState<EditOverpay | null>(null);

  // Сумма — первое, что правят: фокус на ней (после фокуса, который шит ставит сам)
  useEffect(() => {
    formRef.current?.querySelector<HTMLInputElement>('input.money')?.focus({ preventScroll: true });
  }, []);

  const save = async (overpayConfirmed = false) => {
    if (busyRef.current) return;
    const prepared = c.prepare();
    if (!prepared) return;
    busyRef.current = true;
    setSaving(true);
    closing.current = true;
    try {
      // Только изменённое против того, что человек видел при открытии. Ничего не менял — в базу не пишем.
      const patch = changedFields(prepared.input, orig);
      // Кошелёк в другой валюте, чем долг, — без суммы в валюте долга остаток не посчитать. Смотрим долг в базе сейчас, а не то, что
      // успело прочитаться для показа поля.
      const linkedDebt = orig.debtId ? await store.db.debts.get(orig.debtId) : undefined;
      const targetWallet = wallets.find((w) => w.id === prepared.input.walletId);
      if (linkedDebt && targetWallet && targetWallet.currency !== linkedDebt.currency) {
        if (debtAmount === null || debtAmount <= 0) {
          closing.current = false;
          c.fail('Укажите сумму в валюте долга');
          return;
        }
        if (debtAmount !== (orig.debtAmountMinor ?? null)) patch.debtAmountMinor = debtAmount;
      }
      if (Object.keys(patch).length > 0) {
        // Операция по долгу / по расписанию остаётся связанной: связь передаётся явно, а не «по умолчанию». Тогда репозиторий
        // сам проверит новую пару вид+кошелёк против долга (валюта обязана совпасть) и откажет понятным текстом, например
        // для «Перевода»: «У перевода не бывает долга…». Молча потерять или подменить связь нельзя.
        if (orig.debtId) patch.debtId = orig.debtId;
        if (orig.recurringRuleId) patch.recurringRuleId = orig.recurringRuleId;
        if (!overpayConfirmed) {
          // Опечатка «200» → «2000» не должна тихо превратить долг в «погашенный с переплатой»
          const over = await overpayAfterEdit(store, orig, { ...orig, ...patch });
          if (over) {
            closing.current = false;
            setOverpay(over);
            return;
          }
        }
        await store.transactions.update(tx.id, patch);
      }
      prepared.rememberRate(); // курс, набранный руками, запоминаем только после успешного сохранения
      toast.success('Сохранено');
      onClose();
    } catch (e) {
      closing.current = false;
      console.error('Не удалось сохранить правку:', e);
      c.fail(humanError(e, GENERIC_SAVE_ERROR));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  };

  const remove = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setDeleting(true);
    closing.current = true;
    try {
      await store.transactions.softDelete(tx.id);
      toastWithUndo(toast, 'Операция удалена', () => store.transactions.restore(tx.id), 'Операция возвращена');
      onClose();
    } catch (e) {
      closing.current = false;
      console.error('Не удалось удалить операцию:', e);
      setConfirmOpen(false);
      c.fail(humanError(e, 'Не удалось удалить операцию. Ничего не изменилось — попробуйте ещё раз.'));
    } finally {
      busyRef.current = false;
      setDeleting(false);
    }
  };

  const busy = saving || deleting;
  const saveTemplate = useSaveTemplate();

  // «Повторить»: открывает «Новую операцию» с этими же полями и сегодняшней датой. Запись истории заменяется, а не добавляется:
  // «Назад» из новой операции приводит туда же, откуда открыли правку (на список), а не обратно в правку.
  const repeat = () => {
    if (busyRef.current) return;
    const background = (location.state as { background?: unknown } | null)?.background;
    navigate(ADD_PATH, { replace: true, state: { ...(background ? { background } : {}), prefill: prefillOfForm(c.form, c.fee.minor) } });
  };
  // Операция по долгу — не обычный расход: копия без связи с долгом сбила бы остаток, поэтому повторять её нельзя
  const canRepeat = !orig.debtId;
  const summary = (() => {
    const currency = wallets.find((w) => w.id === tx.walletId)?.currency ?? tx.baseCurrency;
    const what = tx.kind === 'expense' ? 'Расход' : tx.kind === 'income' ? 'Доход' : 'Перевод';
    return `${what} ${formatMinor(tx.amountMinor, currency)}`;
  })();

  return (
    <>
      <Sheet
        open
        onClose={onClose}
        history={false}
        isDirty={isFormDirty(c.form, initial, true)}
        dismissible={!busy}
        title={TITLE}
        className={`tx-sheet tx-${c.form.kind}`}
        headerAction={<DateChip c={c} />}
        footer={
          <div className="flex flex-col gap-2">
            {c.errors.form && (
              <p role="alert" className="text-sm font-medium text-danger">
                {c.errors.form}
              </p>
            )}
            <div className={canRepeat ? 'grid grid-cols-[auto_auto_1fr] gap-2' : 'grid grid-cols-[auto_1fr] gap-2'}>
              <Button
                variant="ghost"
                size="lg"
                icon="trash"
                aria-label="Удалить операцию"
                className="!text-danger hover:!bg-danger/10"
                disabled={busy}
                onClick={() => setConfirmOpen(true)}
              >
                Удалить
              </Button>
              {canRepeat && (
                <Button
                  variant="secondary"
                  size="lg"
                  icon="repeat"
                  aria-label="Повторить операцию"
                  title="Повторить: новая операция с теми же полями и сегодняшней датой"
                  disabled={busy}
                  onClick={repeat}
                />
              )}
              <Button size="lg" loading={saving} disabled={busy} onClick={() => void save()}>
                Сохранить
              </Button>
            </div>
          </div>
        }
      >
        <div ref={formRef}>
          <TxLinkNotice tx={orig} />
          {tx.kind === 'expense' && (
            <Receipt txId={tx.id} currency={wallets.find((w) => w.id === tx.walletId)?.currency ?? tx.baseCurrency} />
          )}
          <TxFormFields c={c} wallets={selectableRanked} categories={categoryOptions} onSubmit={() => void save()} {...(knownTags ? { noteTags: knownTags } : {})} />
          {crossDebt && debt && (
            <FieldGroup
              label={`${debtRole?.role === 'entry' ? 'Выдано в долг' : 'Гасит долга'}, ${currencyInfo(debt.currency).symbol}`}
              hint="сумма в валюте долга"
              className="mt-3"
            >
              <AmountInput
                currency={debt.currency}
                value={debtAmount}
                onChange={setDebtAmount}
                label={`${debtRole?.role === 'entry' ? 'Выдано в долг' : 'Гасит долга'}, ${currencyInfo(debt.currency).symbol}`}
                showKeypad={false}
              />
            </FieldGroup>
          )}
          {/* как и «Повторить»: операция по долгу шаблоном не бывает */}
          {canRepeat && c.form.amountMinor !== null && c.form.amountMinor > 0 && c.form.walletId && (
            <Button
              variant="ghost"
              icon="star"
              fullWidth
              className="mt-2"
              onClick={() => saveTemplate.ask(prefillOfForm(c.form, c.fee.minor), categories.find((x) => x.id === c.form.categoryId)?.name ?? null)}
            >
              Сохранить как шаблон
            </Button>
          )}
          {saveTemplate.dialog}
        </div>
      </Sheet>
      <ConfirmDialog
        open={confirmOpen}
        danger
        title="Удалить операцию?"
        message={`${endSentence(summary)} Она пропадёт из списка, остатки пересчитаются${debtEffect}. Сразу после удаления её можно вернуть кнопкой «Отменить».`}
        confirmLabel="Удалить"
        loading={deleting}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmOpen(false)}
      />
      <ConfirmDialog
        open={overpay !== null}
        title="Платежи больше долга"
        message={
          overpay
            ? `После этой правки платежи по долгу станут больше его суммы на ${endSentence(formatMinor(overpay.overMinor, overpay.currency))} Если это опечатка (например, лишний ноль), вернитесь и поправьте сумму. Если так и есть — это переплата.`
            : undefined
        }
        confirmLabel="Это переплата — сохранить"
        cancelLabel="Поправить сумму"
        onConfirm={() => {
          setOverpay(null);
          void save(true);
        }}
        onCancel={() => setOverpay(null)}
      />
    </>
  );
}
