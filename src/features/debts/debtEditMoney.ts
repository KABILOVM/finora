import { computeDebtState, type DebtInfo, type DebtTx } from '@/domain/debts';
import { formatMinor } from '@/domain/money';
import type { CurrencyCode, DebtDirection, Minor, UUID, Wallet } from '@/domain/types';

/** Выдача или пополнение долга деньгами (исходная операция и «добавить ещё»), с кошельком, через который она прошла. */
export interface EntryLine {
  txId: UUID;
  walletId: UUID;
  /** В валюте долга: по ней считаются сумма долга и остаток. */
  amountMinor: Minor;
  /** Сколько прошло через кошелёк — в валюте кошелька (при одной валюте равно amountMinor). */
  walletAmountMinor: Minor;
  walletCurrency: CurrencyCode;
  /** Кошелёк в другой валюте, чем долг: правка суммы долга пересчитывает и списание (по курсу этой же выдачи). */
  cross: boolean;
}

/** Выдачи и пополнения долга по порядку: старые первыми. Та же классификация, что в остатке долга (чужая валюта и удалённые не входят). */
export function debtEntryLines(
  debt: DebtInfo,
  txs: readonly (DebtTx & { walletId: UUID })[],
  wallets: readonly Pick<Wallet, 'id' | 'currency'>[],
): EntryLine[] {
  const walletOf = new Map(txs.map((t) => [t.id, t.walletId]));
  return computeDebtState(debt, txs, wallets).entries.map((e) => ({
    txId: e.txId,
    walletId: walletOf.get(e.txId)!,
    amountMinor: e.amountMinor,
    walletAmountMinor: e.walletAmountMinor,
    walletCurrency: e.walletCurrency,
    cross: e.walletCurrency !== debt.currency,
  }));
}

export interface EntryStep {
  txId: UUID;
  fromMinor: Minor;
  /** 0 — операция убирается целиком. */
  toMinor: Minor;
  /** Только у выдачи с кошелька другой валюты: новое списание в валюте кошелька (по курсу этой же выдачи); 0 — убирается целиком. */
  toWalletMinor?: Minor;
}

type StepEntry = Pick<EntryLine, 'txId' | 'amountMinor'> & Partial<Pick<EntryLine, 'walletAmountMinor' | 'cross'>>;

/** Списание в валюте кошелька для новой суммы в валюте долга — пропорционально прежней выдаче (курс выдачи не меняется), не меньше 1. */
function scaledWallet(e: StepEntry, toMinor: Minor): Minor | undefined {
  if (e.cross !== true || e.walletAmountMinor === undefined) return undefined;
  if (toMinor === 0) return 0;
  const from = BigInt(e.amountMinor);
  const scaled = (2n * BigInt(e.walletAmountMinor) * BigInt(toMinor) + from) / (2n * from);
  return Math.max(1, Number(scaled));
}

const stepOf = (e: StepEntry, toMinor: Minor): EntryStep => {
  const toWalletMinor = scaledWallet(e, toMinor);
  return { txId: e.txId, fromMinor: e.amountMinor, toMinor, ...(toWalletMinor !== undefined ? { toWalletMinor } : {}) };
};

export interface EntryAdjustment {
  steps: EntryStep[];
  /** Часть изменения, которую некуда отнести: денег по долгу выдано меньше, чем убирают. Эти деньги не двигаются. */
  uncoveredMinor: Minor;
}

/**
 * Как подстроить выдачи/пополнения долга под изменение его суммы на deltaMinor (entries — старые первыми).
 * Сумма выросла — растёт последняя выдача; уменьшилась — деньги «возвращаются» с самой поздней выдачи, а если её не хватает,
 * то и с более ранних. Выдач нет вовсе — шагов нет, uncovered = всё изменение (долг «на бумаге»).
 */
export function planEntryAdjustment(entries: readonly StepEntry[], deltaMinor: number): EntryAdjustment {
  const newest = [...entries].reverse();
  if (deltaMinor === 0) return { steps: [], uncoveredMinor: 0 };
  const last = newest[0];
  if (deltaMinor > 0) {
    if (!last) return { steps: [], uncoveredMinor: deltaMinor };
    return { steps: [stepOf(last, last.amountMinor + deltaMinor)], uncoveredMinor: 0 };
  }
  const steps: EntryStep[] = [];
  let left = -deltaMinor;
  for (const e of newest) {
    if (left === 0) break;
    const take = Math.min(e.amountMinor, left);
    steps.push(stepOf(e, e.amountMinor - take));
    left -= take;
  }
  return { steps, uncoveredMinor: left };
}

/** Остаток кошелька падает, если сумма «я дал» выросла или сумма «я взял» уменьшилась; иначе растёт. */
export const walletGoesDown = (direction: DebtDirection, deltaMinor: number): boolean => (direction === 'lent') === (deltaMinor > 0);

/**
 * Что произойдёт с деньгами при правке суммы долга: «Остаток кошелька «Наличные» уменьшится на 200 с.…».
 * walletNames — кошельки, через которые прошли затронутые выдачи (повторы убираются).
 */
export function editMoneyText(
  direction: DebtDirection,
  currency: CurrencyCode,
  deltaMinor: number,
  adjustment: EntryAdjustment,
  walletNames: readonly string[],
): string {
  const moved = Math.abs(deltaMinor) - adjustment.uncoveredMinor;
  const names = [...new Set(walletNames)].map((n) => `«${n}»`);
  const whose = names.length === 1 ? `кошелька ${names[0]}` : names.length > 1 ? `кошельков ${names.join(', ')}` : 'кошелька';
  const verb = walletGoesDown(direction, deltaMinor) ? 'уменьшится' : 'вырастет';
  const parts = [`Остаток ${whose} ${verb} на ${formatMinor(moved, currency)}, а в доходы и расходы месяца это не войдёт.`];
  if (adjustment.uncoveredMinor > 0) {
    parts.push(`Ещё ${formatMinor(adjustment.uncoveredMinor, currency)} не проходили через кошелёк, поэтому они не двигаются.`);
  }
  return parts.join(' ');
}

/** editMoneyText для выдач долга: считает, что изменится, и называет кошельки, через которые они прошли. */
export function entryEditText(
  direction: DebtDirection,
  currency: CurrencyCode,
  deltaMinor: number,
  entries: readonly EntryLine[],
  wallets: readonly Pick<Wallet, 'id' | 'name'>[],
): string {
  const adjustment = planEntryAdjustment(entries, deltaMinor);
  const names = adjustment.steps.flatMap((step) => {
    const walletId = entries.find((e) => e.txId === step.txId)?.walletId;
    const wallet = wallets.find((w) => w.id === walletId);
    return wallet ? [wallet.name] : [];
  });
  // Все затронутые выдачи с кошельков одной другой валюты: на кошельке меняется не сумма долга, а пересчитанное списание — говорим о нём
  const touched = adjustment.steps.map((s) => ({ step: s, entry: entries.find((e) => e.txId === s.txId) }));
  const walletCurrencies = new Set(touched.map((t) => (t.entry?.cross === true ? t.entry.walletCurrency : null)));
  const only = [...walletCurrencies][0];
  if (touched.length > 0 && walletCurrencies.size === 1 && only !== null && only !== undefined && adjustment.uncoveredMinor === 0) {
    const moved = touched.reduce((sum, t) => sum + Math.abs((t.entry?.walletAmountMinor ?? 0) - (t.step.toWalletMinor ?? 0)), 0);
    const whose = [...new Set(names)].length === 1 ? `кошелька «${names[0]}»` : 'кошельков';
    const verb = walletGoesDown(direction, deltaMinor) ? 'уменьшится' : 'вырастет';
    return `Остаток ${whose} ${verb} на ${formatMinor(moved, only)} (по курсу этой выдачи), а в доходы и расходы месяца это не войдёт.`;
  }
  return editMoneyText(direction, currency, deltaMinor, adjustment, names);
}
