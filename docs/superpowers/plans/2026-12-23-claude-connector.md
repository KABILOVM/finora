# Коннектор для Claude (этап 1) — план

> Исполняется в этой сессии по superpowers:executing-plans, test-first.

**Goal:** Claude по личному ключу читает данные Sumoima и добавляет операции.

**Architecture:** вся логика — SQL-функции `security definer` (только `service_role`), проверяемые на PGlite. Edge Function `claude-connector` — тонкий MCP по HTTP в одном файле. Ключ создаётся в приложении; в базе только SHA-256.

**Spec:** `docs/superpowers/specs/2026-12-23-claude-connector-sms-design.md`

## Global Constraints
- `private.sync_guard` не меняется.
- `supabase/schema.sql` выполняется повторно без ошибок.
- Ключ: `smk_` + 32 случайных байта (base64url). Виды доступа этапа 1: `read`, `write`. Вид `sms` — этап 2.
- ИИ не меняет и не удаляет записи.
- Тексты интерфейса на русском.

## Review Focus
- Повтор добавления с тем же `request_id` не создаёт вторую операцию и не меняет первую.
- Чужие кошелёк, категория, операции недоступны по моему ключу.
- Ошибка в одной операции пачки — не записывается ни одна.
- Кошелёк в другой валюте без курса — понятный отказ.
- Отозванный ключ и ключ `read` не пишут.

## Task 1: база
**Files:** `supabase/schema.sql` (новый раздел в конце), `tests/sync/claudeApi.pglite.test.ts`.

**Produces** (все возвращают `jsonb`; ошибки — `errcode 28000` для ключа, `22023` для данных):
- таблица `public.api_keys(id, user_id default auth.uid(), name, key_hash unique, scope, created_at, last_used_at, revoked_at)`; RLS: свои select/insert; update только колонки `revoked_at`.
- `public.api_context(p_key_hash text)` → `{base_currency, scope, wallets:[{id,name,currency,balance,archived}], categories:[{id,name,kind}]}`
- `public.api_operations(p_key_hash, p_from date, p_to date, p_limit int, p_offset int)` → `{total, items:[{date,kind,amount,currency,wallet,to_wallet,category,note,debt,adjustment}]}`
- `public.api_summary(p_key_hash, p_from date, p_to date)` → `{base_currency, income, expense, excluded, by_category:[{category,expense}], by_month:[{month,income,expense}]}`; правила как в `src/db/queries.ts`: долги и корректировки вне итогов, комиссия перевода — расход.
- `public.api_add(p_key_hash, p_ops jsonb)`; элемент `{request_id, kind, amount, wallet, to_wallet?, to_amount?, category?, date, note?}` → `{results:[{request_id, id, created}]}`; до 50 за раз; id = UUID из md5(user_id + request_id); `device_id = 'claude'`.

Суммы наружу — десятичные числа в единицах валюты (JPY, KRW — без копеек, остальные — 2 знака).

- [ ] Тест: ключи, чужие данные, остатки равны `computeBalances`, итоги равны `summarize`, добавление, повтор, откат пачки, курс, права на функции.
- [ ] Убедиться, что падает; написать SQL; `npx vitest run tests/sync` — PASS; commit.

## Task 2: Edge Function
**Files:** `supabase/functions/claude-connector/index.ts`, `src/features/claude/connector.test.ts`.

**Produces:** `handle(req: Request, rpc: Rpc): Promise<Response>`, где `Rpc = (fn: string, args: object) => Promise<{data: unknown; error: {code?: string; message: string} | null}>`. Методы MCP: `initialize`, `ping`, `tools/list`, `tools/call`; уведомления → 202; не POST → 405; без ключа или неверный ключ → 401. Инструменты: `get_context`, `list_operations`, `get_summary`, `add_operations`.

- [ ] Тест с поддельным `rpc`; убедиться, что падает; написать; PASS; commit.

## Task 3: настройки
**Files:** `src/features/claude/apiKeys.ts`, `src/features/claude/ClaudeSection.tsx` (+ тесты), `src/features/settings/SettingsPage.tsx`, `src/features/about/privacyText.ts`, `README.md`.

**Produces:** `newKey(): string`, `hashKey(key): Promise<string>`, `connectorUrl(supabaseUrl): string`. Секция видна только в облачном режиме: адрес коннектора, создать (имя, доступ), ключ показывается один раз, список, отозвать. Отметка «от Claude» у операций с `deviceId === 'claude'`.

- [ ] Тесты; реализация; `npm test && npm run check && npm run lint && npm run build`; commit; push; черновой PR.
