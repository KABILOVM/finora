# Кросс-валютное погашение долгов — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Позволить погашать долг в одной валюте (например USD) с кошелька в другой валюте, во всех потоках долгов, с остатком в валюте долга и справочной курсовой разницей.

**Architecture:** Операция по долгу получает необязательное поле `debtAmountMinor` — сумму в валюте долга. Остаток считается из этих сумм, кошелёк из `amountMinor`, отчёты из снимка в базовой валюте (как сейчас). Три поля формы (сумма в валюте долга, списание, курс) — чистая модель `crossFx.ts`, общая для всех форм. Схема расширяется одним шагом: Dexie v13, раздел 22 в `supabase/schema.sql`.

**Tech Stack:** React 18 + TypeScript + Vite, Dexie 4 (IndexedDB, offline-first), Supabase (Postgres, Edge Functions), vitest, fast-check, pglite, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-cross-currency-debt-repayment-design.md`

## Global Constraints

- Ветка `claude/practical-faraday-anjxu1`; один draft-PR; коммит на каждую задачу (исключение: Task 2 и Task 3 — одна атомарная смена схемы, один коммит после Task 3, как коммит `95dcc8d` для полей `foreign*`: guard-тесты связывают локальные поля с серверной схемой); сообщения коммитов по-русски, как в истории репозитория; в конце сообщения — атрибуция сессии.
- Dexie: следующая версия — **13** (последняя 12, `src/db/database.ts:235-247`). Supabase: новый **раздел 22** в `supabase/schema.sql` (единый файл, папки `migrations` нет; последний раздел 21, `:1287-1313`); в README файла добавить предложение про раздел.
- Релиз: `package.json` 0.15.1 → **0.16.0**; запись сверху `RELEASES` в `src/features/whatsnew/releases.ts` (дата `2026-11-30`, формат `{icon, text}`).
- Курсы: `STALE_AFTER_DAYS = 3` (`src/rates/service.ts:12`); `FX_RATE_DECIMALS = 10` (`src/domain/money.ts:156`). Автопроведение использует только надёжный курс (`pickAutoRate`, `src/recurring/fx.ts:34-40`): ручной «введённый в форме» курс, старше 3 дней и отсутствующий не годятся.
- Операции с `debtId` не входят в доходы/расходы/бюджеты — не менять; остаток кошелька считается по `amountMinor` — не менять.
- CSV (`src/db/backupCsv.ts`) не менять.
- Новые поля — необязательные (`?:`) и nullable: старая строка читается как null. Parse-функции перечисляют поля явно: забытое поле молча теряется при импорте и записи.
- Кросс-валютная операция без `debtAmountMinor` остаётся diagnostic-issue `foreign-currency` и в остаток не входит (старое поведение).
- Тексты интерфейса — по-русски, в стиле соседних экранов.
- Проверки перед каждым коммитом: `npm run typecheck`, `npm run lint`, `npm test`.
- Прод (Task 12) — только после зелёных проверок всей ветки.

## Review Focus

1. **Дрейф округления в трёх полях.** Правка курса и списания не должна менять сумму в валюте долга; правка списания оставляет списание ровно как введено (курс — производная); повторная правка того же поля не накапливает расхождение. Тест в Task 5.
2. **Кошелёк операции сменили на кошелёк той же валюты, что долг** (в форме правки операции или через репозиторий): `debtAmountMinor` не должен остаться «висеть»; обратная смена на другую валюту без суммы в валюте долга — ошибка валидации, а не молчаливый выпад из остатка. Тест в Task 2 и Task 6.
3. **Нет надёжного курса / офлайн.** Форма даёт ввести курс вручную; автопроведение плана ничего не пишет, платёж остаётся в «Просроченных», остаток не меняется; кросс-валютный план не падает на кэше курсов. Тест в Task 9.
4. **«Удалить долг, оставив операции» и «Отменить удаление».** Отвязка очищает `debtAmountMinor`, отмена возвращает; инвариант «`debtAmountMinor` только вместе с `debtId`» не нарушается. Тест в Task 2.
5. **Старые строки и старый сервер.** Строка без поля читается как null; push новых колонок на сервер без раздела 22 удерживается (`SCHEMA_WAIT`), не роняя всю синхронизацию. Тест в Task 3.
6. **Переплата в валюте долга.** Платёж, который в валюте долга больше остатка, требует то же подтверждение переплаты, что и сейчас, и считается по `debtAmountMinor`. Тест в Task 6.

---

### Task 1: Домен — поля, расчёт остатка, курсовая математика

**Files:**
- Modify: `src/domain/types.ts` (`Transaction` рядом с `:137-143`, `RecurringRule`, `Debt` `:184-208`)
- Modify: `src/domain/debts.ts` (`DebtTx` `:18`, `DebtPayment` `:34-38`, `classify` `:80-102`, `computeDebtState` `:108-160`, `debtTxRole` `:167-175`)
- Create: `src/domain/debtFx.ts`
- Test: `tests/domain/debts.test.ts` (дописать), `tests/domain/debtFx.test.ts` (создать)

**Interfaces:**
- Produces (`types.ts`): `Transaction.debtAmountMinor?: Minor | null`; `RecurringRule.debtAmountMinor?: Minor | null`; `Debt.loanFxRate?: number | null`, `Debt.loanFxBase?: CurrencyCode | null` (единиц `loanFxBase` за 1 единицу валюты долга; оба или ни одного).
- Produces (`debts.ts`): `DebtTx` = прежний `Pick` & `Partial<Pick<Transaction, 'debtAmountMinor' | 'baseAmountMinor' | 'baseCurrency'>>`; `DebtPayment` = `{ txId; occurredOn; amountMinor /* в валюте долга */; walletAmountMinor: Minor; walletCurrency: CurrencyCode; baseAmountMinor?: Minor; baseCurrency?: CurrencyCode }`. Остальные экспорты не меняют сигнатур.
- Produces (`debtFx.ts`):
  - `type LoanRate = { base: CurrencyCode; rate: number }`
  - `loanRateOf(debt: Pick<Debt, 'principalMinor' | 'currency' | 'loanFxRate' | 'loanFxBase'>, entries: readonly Pick<DebtPayment, 'amountMinor' | 'baseAmountMinor' | 'baseCurrency'>[]): LoanRate | null`
  - `paymentFxDiff(a: { direction: DebtDirection; debtCurrency: CurrencyCode; payment: Pick<DebtPayment, 'amountMinor' | 'baseAmountMinor' | 'baseCurrency'>; loan: LoanRate | null }): { baseCurrency: CurrencyCode; diffMinor: number } | null`
  - `debtFxDiff(a: { direction; debtCurrency; payments: readonly DebtPayment[]; loan: LoanRate | null }): { baseCurrency: CurrencyCode; diffMinor: number } | null`
  - `planCrossNetting(i: { lentRemainingMinor: Minor; borrowedRemainingMinor: Minor; lentCurrency: CurrencyCode; borrowedCurrency: CurrencyCode; walletCurrency: CurrencyCode; rate: number /* borrowedCurrency за 1 lentCurrency */ }): { walletAmountMinor: Minor; lentAmountMinor: Minor; borrowedAmountMinor: Minor } | null`

- [ ] **Step 1: Failing tests в `tests/domain/debts.test.ts`** (используйте существующие `debt()`/`op()`):
  - `cross-currency payment reduces remaining in debt currency`: долг USD `principalMinor: 10_000`, кошелёк `tjs`, платёж `amountMinor: 115_000, debtAmountMinor: 10_000` → `paidMinor 10_000`, `remainingMinor 0`, `payments[0]` = `{ amountMinor: 10_000, walletAmountMinor: 115_000, walletCurrency: 'TJS' }`.
  - `foreign wallet without debtAmountMinor stays a foreign-currency issue` (прежнее поведение).
  - `debtAmountMinor on same-currency wallet is ignored` (долг TJS, `amountMinor: 10_000, debtAmountMinor: 99` → `paidMinor 10_000`).
  - `invalid debtAmountMinor (0, -1, 1.5, NaN) on a foreign wallet is a bad-amount issue`.
  - `debtTxRole treats a cross-currency payment as payment`.
- [ ] **Step 2: Failing tests в `tests/domain/debtFx.test.ts`:**
  - `loanRateOf`: только «бумага» (principal 10_000, `loanFxRate 11`, base TJS) → `{ base: 'TJS', rate: 11 }`; две выдачи (6_000 за base 66_000 и 4_000 за 46_000, TJS) → `rate 11.2`; выдача 6_000/66_000 + бумажные 4_000 при `loanFxRate 12` → `11.4`; `null`, если бумажная часть есть, а курса нет; `null`, если базовые валюты выдач различаются; `null`, если `loanFxBase` ≠ базе выдач.
  - `paymentFxDiff`: borrowed, loan `{TJS, 11}`, платёж `amountMinor 10_000`, `baseAmountMinor 115_000 TJS` → `diffMinor -5_000`; lent, те же числа → `+5_000`; `null` при другой базе платежа; `null`, если `debtCurrency === loan.base`.
  - `debtFxDiff` суммирует вычислимые платежи, `null`, если вычислимых нет.
  - `planCrossNetting`: lent 10_000 USD, borrowed 100_000 TJS, rate 11, кошелёк TJS → `{ walletAmountMinor: 100_000, lentAmountMinor: 9_091, borrowedAmountMinor: 100_000 }`; кошелёк USD → `walletAmountMinor 9_091` с теми же `lent/borrowed`; кошелёк EUR → `null`. Свойство (fast-check): суммы > 0, не больше остатков, ровно одна сторона равна своему остатку.
- [ ] **Step 3: Run** `npx vitest run tests/domain/debts.test.ts tests/domain/debtFx.test.ts` — Expected: FAIL.
- [ ] **Step 4: Implement.** В `classify` эффективная сумма: валюта кошелька = валюте долга → `amountMinor` (поле `debtAmountMinor` игнорируется); иначе `debtAmountMinor` (валидный положительный `Minor`, иначе issue `bad-amount`; отсутствует — прежний issue `foreign-currency`). `computeDebtState` складывает эффективные суммы и заполняет `DebtPayment` (wallet-поля — из операции, base-поля — если есть). `debtFx.ts`: деньги через `convertMinor` (`src/domain/money.ts:109-122`), курс округлять до `FX_RATE_DECIMALS`; знак разницы: borrowed — `loanBase − paidBase`, lent — `paidBase − loanBase`.
- [ ] **Step 5: Run** те же тесты + `npm run typecheck` — Expected: PASS.
- [ ] **Step 6: Commit** `git add src/domain tests/domain docs && git commit` — «Долги: домен кросс-валютного погашения (сумма в валюте долга, курс займа, разница)».

---

### Task 2: Локальная БД — схема, проверки, репозитории, бэкап

**Files:**
- Modify: `src/db/database.ts` (версия 13 + строка в docblock `:38-60`), `src/sync/tables.ts` (`transactions` `:111-132`, `debts` `:133-152`, `recurring_rules` `:164-183`), `src/db/mergeGroups.ts`, `src/db/validate.ts` (`TxFields`, `parseTxFields`), `src/db/validatePlans.ts` (`DebtData`, `parseDebtData`, `parseRuleData`), `src/db/txChecks.ts` (`checkDebtLink`), `src/db/transactionsRepo.ts` (`TransactionInput`, `KEYS`, `COMPARED`, `fieldsOf`, `fieldsFromRule`, `update`), `src/db/debtsRepo.ts` (`DebtInput`, `INPUT_KEYS`, `DATA_KEYS`, `dataOf`, `softDelete('keep-operations')`, `undoDelete`), `src/db/recurringRepo.ts` (`verify`), `src/db/backupChecks.ts` (`checkPlanRefs`, `checkDebtCurrencies`)
- Test: `tests/db/dexieUpgrade.test.ts`, `tests/db/mergeGroups.test.ts` (`:71`, `:165`), `tests/db/helpers.ts:80`, `tests/db/debtAmount.test.ts` (создать), `tests/integration/debtAmountBackup.integration.test.ts` (создать по образцу `foreignBackup.integration.test.ts`)

**Interfaces:**
- Consumes: типы из Task 1.
- Produces: `TransactionInput.debtAmountMinor?: Minor | null`; `DebtInput.loanFxRate?: number | null`, `DebtInput.loanFxBase?: CurrencyCode | null`; `RuleInput.debtAmountMinor?: Minor | null`.
- Produces: `checkDebtLink(ctx, f: { debtId: UUID | null; debtAmountMinor?: Minor | null }, wallet, prev?)` — прежние проверки, кроме совпадения валют, плюс: нет `debtId` → `debtAmountMinor` должен быть пуст; валюты равны → пуст; валюты разные → обязателен, положительное целое, иначе `ValidationError('Укажите сумму в валюте долга «…» (XXX)')`.

- [ ] **Step 1: Failing tests `tests/db/debtAmount.test.ts`:**
  - `creates a cross-currency payment with debtAmountMinor` (USD-долг, TJS-кошелёк → строка хранит `debtAmountMinor`).
  - `rejects a different-currency wallet without debtAmountMinor` (текст «Укажите сумму в валюте долга»).
  - `rejects debtAmountMinor when wallet currency equals debt currency`; `rejects debtAmountMinor without debtId`; `rejects debtAmountMinor on a transfer`.
  - `moving a cross-currency payment to a same-currency wallet clears debtAmountMinor`; `moving a same-currency payment to a foreign wallet without debtAmountMinor throws`.
  - `softDelete keep-operations clears debtAmountMinor, undoDelete restores it`.
  - `debt loanFxRate and loanFxBase are saved together or rejected` (одно без другого, `rate <= 0`, `NaN`).
  - `rule with debtAmountMinor requires a debtId and a wallet currency different from the debt's`.
- [ ] **Step 2: Failing tests** в `tests/db/dexieUpgrade.test.ts` (блок v13: старые строки получают `debtAmountMinor/loanFxRate/loanFxBase = null`, ставится resync по образцу блока v10), `tests/db/mergeGroups.test.ts` (новые поля распределены по группам), `tests/integration/debtAmountBackup.integration.test.ts` (экспорт→импорт JSON сохраняет все три поля; импорт отклоняет кросс-валютную операцию без `debtAmountMinor`).
- [ ] **Step 3: Run** `npx vitest run tests/db tests/integration` — Expected: FAIL.
- [ ] **Step 4: Implement.** Образец — коммит `95dcc8d` (поля `foreignCurrency/foreignAmountMinor`, Dexie v10) и блоки v7–v10 в `database.ts`: `this.version(13).stores({}).upgrade(...)` с `modify`, resync через `meta`; поля в `tables.ts` как `nullable: true` (`'int'` для сумм, `'num'` для курса, `'text'` для базы); группы в `mergeGroups.ts`: `debtAmountMinor` — в группу сумм транзакции, `loanFxRate`+`loanFxBase` — в группу суммы долга; `debtAmountMinor` у `RecurringRule` — рядом с `amountMinor`. `parseTxFields`/`parseDebtData`/`parseRuleData`: диапазон `1..1e15`, пара `loanFx*` вместе, `rate > 0` и конечный. `update()` в `transactionsRepo`: после смены кошелька пересчитать инвариант (см. тесты). `softDelete('keep-operations')` очищает поле, `undoDelete` возвращает его (хранить значение так же, как хранится `debtId`).
- [ ] **Step 5: Run** `npx vitest run tests/db tests/integration` + `npm run typecheck` — Expected: PASS (включая прежние guard-тесты `mergeGroups`).
- [ ] **Step 6: Не коммитить.** Guard-тесты синхронизации (`tests/sync`) зависят от серверной схемы из Task 3; коммит общий, после Task 3.

---

### Task 3: Supabase — раздел 22 и синхронизация

**Files:**
- Modify: `supabase/schema.sql` (раздел 22 в конец; README в начале файла `:39`), `src/sync/supabaseTransport.ts` (`LATE_COLUMN_SETS` `:97-107`), `src/sync/pushPhase.ts` (`SCHEMA_WAIT` `:88-94`), `src/sync/memoryRules.ts` (transactions `:218-253`, debts `:255-273`, recurring_rules)
- Test: `tests/sync/factories.ts:98`, `tests/sync/conformanceStage2.ts` (`:83-89`, `:346-365`), `tests/sync/schema.upgrade.pglite.test.ts` (`:113`, `:155-160`), `tests/sync/oldServerDebtAmount.adversarial.test.ts` (создать по образцу `oldServerForeign.adversarial.test.ts`)

**Interfaces:**
- Produces: колонки `transactions.debt_amount_minor`, `recurring_rules.debt_amount_minor` (тот же тип, что `foreign_amount_minor`), `debts.loan_fx_rate numeric(20,10)`, `debts.loan_fx_base text`. Имена CHECK-ограничений и их зеркало в `memoryRules.ts` совпадают: `transactions_debt_amount_range`, `transactions_debt_amount_link`, `recurring_rules_debt_amount_range`, `recurring_rules_debt_amount_link`, `debts_loan_fx`.

- [ ] **Step 1: Failing tests:** conformance (`conformanceStage2.ts`): граничные значения `debt_amount_minor` (0 и `1e15+1` отклоняются, `1` и `1e15` принимаются), `debt_amount_minor` без `debt_id` отклоняется, `debt_amount_minor` у `kind='transfer'` отклоняется, `loan_fx_rate` без `loan_fx_base` отклоняется, `loan_fx_rate = 'NaN'` отклоняется; `oldServerDebtAmount.adversarial.test.ts`: на схеме без колонок push удерживает строки (`held`), остальная синхронизация идёт; `schema.upgrade.pglite.test.ts`: раздел 22 применяется повторно без ошибок и без изменения данных.
- [ ] **Step 2: Run** `npx vitest run tests/sync` — Expected: FAIL.
- [ ] **Step 3: Implement.** `schema.sql` раздел 22 по образцу раздела 19 (`:1208-1245`, колонки + ограничения через `do $$ … not valid; validate … exception when check_violation → raise warning`) и раздела 14 (`:1020-1058`); шапка раздела: «выполнить до выкладки приложения, безопасно перезапускать». Ограничения: `debt_amount_minor is null or debt_amount_minor between 1 and 1000000000000000`; `debt_amount_minor is null or (debt_id is not null and kind <> 'transfer')`; `(loan_fx_rate is null and loan_fx_base is null) or (loan_fx_rate > 0 and loan_fx_rate <> 'NaN' and loan_fx_base ~ '^[A-Z]{3}$')`. `LATE_COLUMN_SETS`/`SCHEMA_WAIT` — «раздел 22 — …» по образцу раздела 19. Фикстуры и `memoryRules` — зеркало ограничений.
- [ ] **Step 4: Run** `npm run typecheck && npm run lint && npm test` — Expected: PASS (вместе с изменениями Task 2).
- [ ] **Step 5: Commit** (общий для Task 2 и Task 3): `git add src supabase tests` — «Долги: хранение суммы в валюте долга и курса займа (Dexie v13, раздел 22, синхронизация)».

---

### Task 4: Серверные напоминания учитывают сумму в валюте долга

**Files:**
- Modify: `supabase/functions/send-reminders/index.ts` (`debtRemainingMinor` `:717-734`, `DebtTxLite` `:580-585`, `parseDebtTxRow` `:1093-1098`, select `:1374`)
- Test: `src/push-server/core.test.ts` (`:260-265`), `src/push-server/testkit.ts` (`:106`, `:167`), `src/push-server/pgliteKit.ts` (`:71`)

**Interfaces:**
- Consumes: колонка `debt_amount_minor` из Task 3.
- Produces: `debtRemainingMinor` суммирует `debt_amount_minor` для операций с кошелька другой валюты и `amount_minor` — для кошелька в валюте долга; такая же логика, как `classify` в Task 1.

- [ ] **Step 1: Failing test** в `core.test.ts`: `reminder remaining counts a TJS payment against a USD debt by debt_amount_minor` (долг USD 100.00, платёж `amount_minor 115_000`, `debt_amount_minor 10_000` → остаток 0, план остановлен); `payment on a foreign wallet without debt_amount_minor is still ignored`.
- [ ] **Step 2: Run** `npx vitest run src/push-server` — Expected: FAIL.
- [ ] **Step 3: Implement** в `index.ts` (select-список и тип строки получают `debt_amount_minor`); тестовые наборы (`testkit.ts`, `pgliteKit.ts`) — колонка в INSERT.
- [ ] **Step 4: Run** `npx vitest run src/push-server` — Expected: PASS.
- [ ] **Step 5: Commit** — «send-reminders: остаток долга по сумме в валюте долга».

---

### Task 5: Модель трёх полей формы

**Files:**
- Create: `src/features/debts/crossFx.ts`, `src/features/debts/useCrossFx.ts`, `src/features/debts/CrossFxFields.tsx`
- Test: `src/features/debts/crossFx.test.ts` (создать), `src/features/debts/CrossFxFields.test.tsx` (создать)

**Interfaces:**
- Consumes: `convertMinor` (`src/domain/money.ts`), `parseRateText`/`formatRate` (`src/features/transactions/txForm.ts:220-237`), `useRates().getRate` (`src/rates/service.ts:310-335`), `rateFromAmounts` (`src/features/trips/tripRates.ts:90-95`).
- Produces (`crossFx.ts`, чистые):
  - `type CrossFxState = { debtMinor: Minor | null; walletMinor: Minor | null; rate: number | null /* единиц валюты кошелька за 1 единицу валюты долга */ }`
  - `type CrossFxEdit = { field: 'debt'; minor: Minor | null } | { field: 'wallet'; minor: Minor | null } | { field: 'rate'; rate: number | null }`
  - `applyCrossFxEdit(s: CrossFxState, e: CrossFxEdit, c: { debtCurrency: CurrencyCode; walletCurrency: CurrencyCode }): CrossFxState`
  - `initialCrossFx(debtMinor: Minor | null, rate: number | null, c): CrossFxState`
- Produces (`useCrossFx.ts`): `useCrossFx(debtCurrency: CurrencyCode, wallet: Pick<Wallet,'currency'> | undefined, initialDebtMinor?: Minor): { state: CrossFxState; edit: (e: CrossFxEdit) => void; rateStatus: 'ok' | 'stale' | 'missing' | 'entered'; resolve(): { ok: false; error: string } | { ok: true; debtMinor: Minor; walletMinor: Minor; remember: () => void } }` — курс берётся из `getRate(debtCurrency, wallet.currency)`; `remember` сохраняет введённый курс (`rememberEnteredRate`), как `useWalletFx`.
- Produces (`CrossFxFields.tsx`): `CrossFxFields({ debtCurrency, walletCurrency, fx: ReturnType<typeof useCrossFx> })` — три поля («Сумма в {debtCurrency}», «Спишется, {walletCurrency}», «Курс: сколько {walletCurrency} за 1 {debtCurrency}»), подсказка при `stale/missing`.

- [ ] **Step 1: Failing tests `crossFx.test.ts`:** правка суммы долга при `rate 11.5` → `walletMinor = convertMinor(...)`, `rate` не меняется; правка курса → `debtMinor` не меняется, `walletMinor` пересчитан; правка списания → `walletMinor` ровно как введено, `debtMinor` не меняется, `rate` = производная; при `rate: null` правка суммы долга не трогает `walletMinor`. Свойство fast-check: для любой последовательности правок `debtMinor` меняется только правкой `field: 'debt'`, а `walletMinor` после правки `field: 'wallet'` равен введённому. `CrossFxFields.test.tsx`: три поля рендерятся, при `rateStatus: 'missing'` показано предупреждение и поле курса доступно.
- [ ] **Step 2: Run** `npx vitest run src/features/debts/crossFx.test.ts src/features/debts/CrossFxFields.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** (правила пересчёта — из спеки; суммы только через `convertMinor`).
- [ ] **Step 4: Run** те же тесты — Expected: PASS.
- [ ] **Step 5: Commit** — «Долги: общая форма «сумма в валюте долга / списание / курс»».

---

### Task 6: Разовый платёж

**Files:**
- Modify: `src/features/debts/PaymentSheet.tsx` (`:72`, `:158`, `:169-176`), `src/features/debts/debtActions.ts` (`savePayment` `:160-174`), `src/features/debts/PaymentsList.tsx` (`:62-77`, `IssuesNotice` `:140-178`), `src/features/debts/DebtDetailPage.tsx`, `src/features/debts/debtForm.ts` (`validatePayment` `:213-226`), `src/features/transactions/EditTransactionSheet.tsx` (`:162-203`), `src/features/transactions/TxLinkNotice.tsx:30-31`, `src/features/transactions/txDisplay.ts` (`secondLine` `:136-145`), `src/features/debts/editOverpay.ts`
- Test: `src/features/debts/debtDetail.test.tsx` (`:253-275`, `:493-502`), `src/features/debts/debtActions.test.ts`, `src/features/transactions/EditTransactionSheet.links.test.tsx` (`:79`, `:103-110`), `e2e/flows/18-debts.spec.ts` (`:380-415`)

**Interfaces:**
- Consumes: `useCrossFx`, `CrossFxFields` (Task 5); `checkDebtLink` (Task 2); `DebtPayment` (Task 1).
- Produces: `savePayment` принимает дополнительное `debtAmountMinor?: Minor` и передаёт его в `store.transactions.create`; `validatePayment` проверяет переплату по сумме в валюте долга.

- [ ] **Step 1: Failing tests** (`debtDetail.test.tsx`): `repays a USD debt from a TJS wallet` — вводятся 100 USD, списание 1150 TJS, курс 11,5 → в базе операция `amountMinor 115_000`, `debtAmountMinor 10_000`, остаток 0, строка в «Платежах» показывает «100 $» и «1 150 с.»; `no USD wallet no longer blocks the payment button` (кнопка активна, предупреждения «Нет кошелька в валюте» нет); `payment above remaining in debt currency asks for overpay confirmation`; `payment from a wallet of the debt currency keeps one amount field`; `IssuesNotice` для операции без суммы в валюте долга остаётся. `debtActions.test.ts`: `savePayment passes debtAmountMinor`. `EditTransactionSheet.links.test.tsx`: смена кошелька платежа на кошелёк в валюте долга очищает сумму в валюте долга; смена на другую валюту показывает поля формы Task 5 и не сохраняется без суммы. e2e: сценарий погашения USD-долга с TJS-кошелька вместо проверки «Нет кошелька».
- [ ] **Step 2: Run** `npx vitest run src/features/debts src/features/transactions` — Expected: FAIL.
- [ ] **Step 3: Implement.** `PaymentSheet`: кандидаты — все не архивные кошельки; если валюта кошелька ≠ валюте долга, показать `CrossFxFields` вместо одного поля суммы; снимок курса к базовой — как сейчас (`useWalletFx`); текст `TxLinkNotice` — «кошелёк в другой валюте: укажите сумму в валюте долга». `PaymentsList`: основная сумма — в валюте долга, вторая строка — списание с кошелька. Редактирование операции: если сменилась валюта кошелька, форма сама очищает/запрашивает `debtAmountMinor` (Review Focus 2).
- [ ] **Step 4: Run** `npx vitest run src/features/debts src/features/transactions` и `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** — «Долги: погашение с кошелька в другой валюте».

---

### Task 7: Курс займа и курсовая разница

**Files:**
- Modify: `src/features/debts/DebtSheet.tsx` (поле «Курс на момент займа»), `src/features/debts/DebtSummaryCard.tsx` (`:82-87`, строка разницы), `src/features/debts/PaymentsList.tsx` (разница в строке платежа), `src/features/debts/PaymentSheet.tsx` (необязательный ввод курса займа для старого долга), `src/features/debts/debtActions.ts` (`saveDebtLoanRate`)
- Test: `src/features/debts/debtFxUi.test.tsx` (создать), `src/features/debts/debtActions.test.ts`

**Interfaces:**
- Consumes: `loanRateOf`, `debtFxDiff`, `paymentFxDiff` (Task 1); `DebtInput.loanFx*` (Task 2).
- Produces: `saveDebtLoanRate(store, debtId: UUID, loan: { rate: number; base: CurrencyCode } | null): Promise<void>`.

- [ ] **Step 1: Failing tests (`debtFxUi.test.tsx`):** `new foreign-currency debt prefills the loan rate from the current rate and saves it`; `debt in base currency has no loan-rate field`; `summary shows -50 с. rate difference for borrowed $100 at 11 repaid at 11.5` (поясняющий текст: «Курсовая разница, только для справки»); `no rate difference when loan rate is unknown (legacy debt)`; `legacy debt: optional loan-rate input in the payment sheet saves loanFx* and then the difference appears`; `difference hidden when payment base currency differs from loan base`; `difference never enters income/expense summary` (месячная сводка не меняется).
- [ ] **Step 2: Run** `npx vitest run src/features/debts/debtFxUi.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** (разница показывается только при `debtFxDiff !== null`; подпись знака: плюс — выгода, минус — потеря).
- [ ] **Step 4: Run** `npx vitest run src/features/debts` — Expected: PASS.
- [ ] **Step 5: Commit** — «Долги: курс займа и справочная курсовая разница».

---

### Task 8: Выдача, пополнение и правка суммы долга с движением денег

**Files:**
- Modify: `src/features/debts/DebtMoneySection.tsx` (`:49`, `:62`, `:80-94`, `:108-112`), `src/features/debts/DebtSheet.tsx` (`:158`, `:170`, `:243-262`), `src/features/debts/TopUpSheet.tsx` (`:73`), `src/features/debts/debtActions.ts` (`IssueMovement` `:9-14`, `saveNewDebt` `:41-68`, `saveTopUp` `:208-245`, `saveDebtEdit` `:92-143`), `src/features/debts/debtEditMoney.ts` (`planEntryAdjustment` `:40-57`)
- Test: `src/features/debts/debtsPage.test.tsx` (`:223-230`), `debtActions.test.ts` (`:73-78`, `:175-180`), `debtTopUp.actions.test.ts` (`:90-95`, `:207-212`), `debtEdit.actions.test.ts` (`:240-250`)

**Interfaces:**
- Produces: `IssueMovement` = `{ walletId; txId; fx?; walletAmountMinor?: Minor }` — если `walletAmountMinor` задан и кошелёк в другой валюте, операция создаётся с `amountMinor = walletAmountMinor` и `debtAmountMinor = principal` (или суммы пополнения). `planEntryAdjustment` для кросс-валютной выдачи возвращает пару `{ debtAmountMinor, amountMinor }`: новая сумма в валюте долга и списание по курсу этой же выдачи (`convertMinor(newDebt, debtCurrency, walletCurrency, entryAmount / entryDebtAmount)`).

- [ ] **Step 1: Failing tests:** `new USD debt can move money from a TJS wallet` (операция `amountMinor` в TJS, `debtAmountMinor = principal`, долг создан); `«на бумаге» only when the checkbox is off or there are no wallets at all`; `top-up of a cross-currency debt from a TJS wallet`; `editing debt amount from $100 to $120 recalculates the wallet amount by the entry's own rate` (выдача 1100 TJS на $100 → правка до $120 даёт 1320 TJS); `editing a same-currency entry keeps the old behavior`.
- [ ] **Step 2: Run** `npx vitest run src/features/debts` — Expected: FAIL.
- [ ] **Step 3: Implement** (`DebtMoneySection`: кандидаты — все кошельки; при чужой валюте — `CrossFxFields`; текст «на бумаге» — «Нет кошельков…»).
- [ ] **Step 4: Run** `npx vitest run src/features/debts` — Expected: PASS.
- [ ] **Step 5: Commit** — «Долги: выдача и пополнение с кошелька в другой валюте».

---

### Task 9: «Оплата частями»

**Files:**
- Modify: `src/features/debts/PayInPartsSheet.tsx` (`:60`, `:69`, `:149-151`, `:162`), `src/features/debts/debtActions.ts` (`savePayInParts` `:316-324`, `createPlan` `:326-343`), `src/db/transactionsRepo.ts` (`createFromRule` `:450-469`, `debtFit` `:379-398`, `fieldsFromRule` `:360-377`), `src/recurring/autoPost.ts` (`:155-175`), `src/recurring/fx.ts` (`needsFx`, `pickAutoRate`), `src/features/recurring/PostSheet.tsx` (`:62`, `:153-159`, `:195`, `:254-258`), `src/features/recurring/UpcomingWidget.tsx` (`:101-131`), `src/recurring/ruleForm.ts` (`:126-131`)
- Test: `tests/db/debtPlanFit.test.ts` (`:39`, `:192`, `:218`), `tests/db/recurring.test.ts`, `src/recurring/autoPost.test.ts` (создать/дописать рядом с существующим), `src/features/recurring/ruleSheet.test.tsx` (`:239`), `src/recurring/ruleForm.test.ts` (`:119-123`, `:234`)

**Interfaces:**
- Consumes: `RecurringRule.debtAmountMinor` (Task 1–2), `getRate`, `pickAutoRate`.
- Produces: `createFromRule` принимает опциональный курс «валюта кошелька за 1 валюту долга» (как сейчас передаётся `fx`); для правила с `debtAmountMinor !== null` кошельковая сумма = `convertMinor(min(debtAmountMinor, остаток в валюте долга), debt→wallet, rate)`, у операции `debtAmountMinor` = эта же сумма; без курса — ошибка «нет курса» того же вида, что в `autoPost.noRate`. `debtFit` режет по остатку в валюте долга.

- [ ] **Step 1: Failing tests:** `auto-post of a USD plan from a TJS wallet writes wallet amount by the reliable rate and debtAmountMinor`; `last payment is capped at the remaining in debt currency`; `stale rate (>3 days) → nothing written, rule marked noRate, payment stays overdue`; `entered rate is rejected by auto-post, accepted in PostSheet`; `same-currency plan behaves as before`; `rule form accepts a wallet in another currency when the debt is cross-currency`; `PayInPartsSheet: amount input is in debt currency and payoffPlan uses debt-currency remaining`.
- [ ] **Step 2: Run** `npx vitest run tests/db src/recurring src/features/recurring src/features/debts` — Expected: FAIL.
- [ ] **Step 3: Implement.** План хранит `amountMinor` (оценка в валюте кошелька на момент создания — для прогноза и подписи) и `debtAmountMinor` (источник правды); `forecast.ts:529` и `cashCalendar.ts:322-330` не меняются.
- [ ] **Step 4: Run** те же тесты — Expected: PASS.
- [ ] **Step 5: Commit** — «Долги: оплата частями с кошелька в другой валюте».

---

### Task 10: Кросс-валютный взаимозачёт

**Files:**
- Modify: `src/features/debts/netting.ts` (`planNetting` `:37-65`, `nettableCurrencies` `:68`; добавить `crossNettablePairs`), `src/features/debts/people.ts` (`groupByPerson` `:44-87`, `canNet` `:93`), `src/features/debts/NettingSheet.tsx`, `src/features/debts/PersonDebtsPage.tsx` (`:107-110`, `:181-183`), `src/features/debts/debtActions.ts` (`saveNetting` `:272-290`, `undoNetting` `:293-298`)
- Test: `src/features/debts/netting.test.ts` (`:95-99`, `:111-`), `src/features/debts/people.test.ts` (`:84-86`, `:131-141`), `src/features/debts/debtsNetting.test.tsx` (`:112-137`), `src/features/debts/debtNetting.actions.test.ts` (`:86-91`)

**Interfaces:**
- Consumes: `planCrossNetting` (Task 1), `useCrossFx` (Task 5), `store.transactions.create` с `debtAmountMinor` (Task 2).
- Produces: `crossNettablePairs(debts: readonly DebtView[]): { lentDebtId: UUID; borrowedDebtId: UUID; lentCurrency: CurrencyCode; borrowedCurrency: CurrencyCode }[]` (долги одного человека `personKey`, обе стороны с остатком > 0, валюты разные); `saveCrossNetting(store, a: { lentDebtId: UUID; borrowedDebtId: UUID; walletId: UUID; date: IsoDate; rate: number; txIds: [UUID, UUID]; fx?: FxSnapshot }): Promise<void>` — одна Dexie-транзакция, два платежа с одним кошельком и **одной суммой кошелька**, заметка `'Взаимозачёт'`; сторона в валюте кошелька без `debtAmountMinor`, другая — с `debtAmountMinor`. `undoNetting` отменяет и кросс-валютный зачёт.

- [ ] **Step 1: Failing tests:** `person with USD receivable and TJS payable shows a cross-netting button` (одна кнопка на пару валют, прежние однотипные кнопки на месте); `cross netting from a TJS wallet closes the smaller side and reduces the other by rate` (lent $100, borrowed 1000 TJS при 11 → borrowed закрыт, lent −$90,91, баланс кошелька не изменился); `wallet currency must be one of the two debt currencies` (кошелёк EUR недоступен); `undo restores both debts`; `same-currency netting unchanged`; `property: wallet balance never changes after cross-netting`.
- [ ] **Step 2: Run** `npx vitest run src/features/debts` — Expected: FAIL.
- [ ] **Step 3: Implement** (курс по умолчанию — `getRate(lentCurrency, borrowedCurrency)`, правка вручную; предпросмотр шага показывает обе суммы и остатки после зачёта).
- [ ] **Step 4: Run** `npx vitest run src/features/debts` — Expected: PASS.
- [ ] **Step 5: Commit** — «Долги: взаимозачёт в разных валютах».

---

### Task 11: Остаточные тесты, релиз, PR

**Files:**
- Modify: `package.json` (`0.16.0`), `package-lock.json` (поле `version`), `src/features/whatsnew/releases.ts` (запись сверху)
- Test: оставшиеся тесты со старым ограничением: `src/features/debts/debtsPage.test.tsx`, `src/features/debts/debtSummary.test.ts:86`, `src/features/debts/editOverpay.test.ts:83-86`, `tests/db/debts.test.ts:120-156`, `tests/db/backupPlans.test.ts:200-209`, `tests/db/hooksPlans.test.tsx:82-85`, `src/features/debts/debtProps.adversarial.test.ts:48-55`, `src/features/debts/people.test.ts`, `tests/integration/csvUnchanged.test.ts` (создать)

- [ ] **Step 1:** Найти все упавшие тесты: `npm test 2>&1 | tail -80`. Каждый — либо переписать под новое поведение (кросс-валютная операция с `debtAmountMinor` входит в остаток), либо оставить как проверку старого поведения для операции **без** `debtAmountMinor`. Тест, убранный без замены, не допускается.
- [ ] **Step 2: Failing test** `tests/integration/csvUnchanged.test.ts`: `csv export of a cross-currency debt payment keeps the existing header and columns` (заголовок `backupCsv.ts:11-22` без изменений, платёж — строка расхода в валюте кошелька).
- [ ] **Step 3:** Поднять версию (`package.json`, `package-lock.json`), записать в `RELEASES`: 3 пункта (погашение с любого кошелька; взаимозачёт и оплата частями в разных валютах; курсовая разница справочно), дата `2026-11-30`.
- [ ] **Step 4: Run** `npm run typecheck && npm run lint && npm test` — Expected: PASS. Затем e2e-скрипт из `package.json` для `e2e/flows/18-debts.spec.ts` (`--trace off`) — Expected: PASS.
- [ ] **Step 5: Commit**, `git push -u origin claude/practical-faraday-anjxu1`, открыть **draft**-PR по шаблону репозитория (если есть `.github/pull_request_template.md`; секции с секретами пропускать); в описании: решения из спеки, порядок выкладки (SQL раздела 22 → функция `send-reminders` → приложение), SQL отката (`alter table … drop column if exists …` для четырёх колонок). Подписаться на активность PR (`subscribe_pr_activity`).

---

### Task 12: Применение на проде (после зелёных проверок Task 11)

**Files:** нет (операции через Supabase MCP); артефакты — резервная копия кода функции в scratchpad.

- [ ] **Step 1: Найти проект.** `mcp__Supabase__list_projects`; выбрать проект, имя которого соответствует Finora. Если подходящих несколько или ни одного — остановиться и сообщить пользователю, **ничего не применяя**.
- [ ] **Step 2: Предпроверка.** `list_tables` (есть `transactions`, `debts`, `recurring_rules`), `get_edge_function` для `send-reminders` — сохранить текущий код в scratchpad.
- [ ] **Step 3: Применить SQL.** Раздел 22 из `supabase/schema.sql` через `execute_sql` (аддитивные nullable-колонки, безопасно повторять). Проверить: `list_tables` показывает четыре новые колонки, `get_advisors` без новых замечаний.
- [ ] **Step 4: Задеплоить функцию.** `deploy_edge_function` для `send-reminders` из `supabase/functions/send-reminders/`; проверить `get_edge_function` и логи (`query_logs`) на отсутствие ошибок.
- [ ] **Step 5: Отчёт.** Выписать пользователю, что применено, к какому проекту, где резервная копия и SQL отката; слияние PR и выкладку приложения делает пользователь.

---

## Self-review

- **Покрытие спеки:** погашение с любого кошелька → T6; три поля → T5; курс на момент ввода → T5 (`useCrossFx`); остаток в валюте долга → T1; курсовая разница, курс займа, скрытие → T1, T7; правка суммы долга → T8; оплата частями → T9; взаимозачёт → T10; все потоки (выдача/пополнение) → T8; CSV не менять → T11; поставка → T11; прод → T12; сервер/напоминания → T3, T4.
- **Согласованность имён:** `debtAmountMinor`, `loanFxRate`, `loanFxBase`, `LoanRate`, `CrossFxState/CrossFxEdit`, `planCrossNetting`, `crossNettablePairs`, `saveCrossNetting` — везде одни и те же.
- **Допущение, которое исполнитель обязан проверить по коду:** точные сигнатуры существующих `savePayment`, `createFromRule`, `store.transactions.create`, `FxSnapshot` не прочитаны при составлении плана; номера строк взяты из разведки и могут сдвинуться — ориентироваться на имена функций.
