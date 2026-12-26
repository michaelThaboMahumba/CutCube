import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { addUser, asBillingRole, asUser, createSchemaDb, loadMigrations, resetRole } from './db.ts';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

describe('CutCube billing schema foundation', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createSchemaDb();
  }, 120_000);

  afterAll(async () => {
    await resetRole(db);
    await db.close();
  });

  beforeEach(async () => {
    await resetRole(db);
    await db.exec('truncate table auth.users cascade');
    await addUser(db, USER_A, { email: 'a@example.com', anonymous: false });
    await addUser(db, USER_B, { anonymous: true });
  });

  it('applies all versioned migrations in order with RLS on every exposed table', async () => {
    expect(loadMigrations().map((m) => m.name)).toEqual([
      '20261225120000_initial_schema.sql',
      '20261225120100_billing_and_usage.sql',
      '20261226000001_billing_config_and_roles.sql',
      '20261226000002_periods_wallet_receipts.sql',
      '20261226000003_reservations_ledger_state.sql',
      '20261226000004_billing_functions.sql',
      '20261226000005_retire_legacy_usage.sql',
      '20261226000006_billing_management.sql',
    ]);

    const publicTables = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' order by c.relname`,
    );
    expect(publicTables.rows.map((r) => r.relname)).toEqual([
      'billing_events',
      'profiles',
      'subscriptions',
    ]);
    expect(publicTables.rows.every((r) => r.relrowsecurity)).toBe(true);

    const privateTables = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'private' and c.relkind = 'r'`,
    );
    expect(privateTables.rows.length).toBeGreaterThan(20);
    expect(privateTables.rows.every((r) => r.relrowsecurity)).toBe(true);
  });

  it('isolates users under RLS and blocks client writes to billing rows', async () => {
    await asBillingRole(db);
    await db.query(
      `insert into public.subscriptions (user_id, plan, status, next_billing_date)
       values ($1, 'go', 'active', now() + interval '30 days'),
              ($2, 'pro', 'active', now() + interval '30 days')`,
      [USER_A, USER_B],
    );
    await db.query(
      `insert into public.billing_events (webhook_id, event_type, payload, user_id)
       values ('msg_a', 'subscription.active', '{}'::jsonb, $1),
              ('msg_b', 'subscription.active', '{}'::jsonb, $2)`,
      [USER_A, USER_B],
    );

    await asUser(db, USER_A);
    expect((await db.query('select id from public.profiles')).rows).toEqual([{ id: USER_A }]);
    expect((await db.query('select user_id from public.subscriptions')).rows).toEqual([
      { user_id: USER_A },
    ]);
    await expect(db.query('select * from public.billing_events')).rejects.toThrow(
      /permission denied/i,
    );
    await expect(
      db.query(`update public.subscriptions set plan = 'pro' where user_id = $1`, [USER_A]),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      db.query(`update public.profiles set dodo_customer_id = 'cus_evil' where id = $1`, [USER_A]),
    ).rejects.toThrow(/permission denied/i);
    expect(
      (await db.query(`update public.profiles set display_name = 'Alice' where id = $1`, [USER_B]))
        .affectedRows ?? 0,
    ).toBe(0);
  });

  it('denies client roles all access to the private schema and billing functions', async () => {
    await asUser(db, USER_A);
    await expect(db.query('select * from private.zen_accounts')).rejects.toThrow(
      /permission denied/i,
    );
    await expect(db.query('select private.get_usage_summary($1)', [USER_A]))
      .rejects.toThrow(/permission denied/i);
  });

  it('enforces role least privilege and append-only ledgers', async () => {
    await asBillingRole(db);
    const canWrite = await db.query<{ ok: boolean }>(
      `select has_schema_privilege('cutcube_billing', 'private', 'USAGE')
            and has_table_privilege('cutcube_billing', 'private.usage_reservations', 'INSERT')
            and has_table_privilege('cutcube_billing', 'private.usage_ledger', 'INSERT')
            and has_table_privilege('cutcube_billing', 'private.usage_ledger', 'UPDATE') = false
            and has_table_privilege('cutcube_billing', 'private.usage_ledger', 'DELETE') = false
            and has_function_privilege('cutcube_billing', 'private.reserve_usage(uuid, uuid, text, text, text, numeric, text, text, bigint, bigint)', 'EXECUTE')
            and has_sequence_privilege('cutcube_billing', 'private.usage_ledger_id_seq', 'USAGE') as ok`,
    );
    expect(canWrite.rows[0].ok).toBe(true);
  });

  it('prevents overlapping effective pricing intervals', async () => {
    await db.query(
      `insert into private.customer_service_rates
         (plan, service, unit, zen_credits_per_unit, currency, effective_from, effective_to)
       values ('zen', 'voiceover', 'characters', 0.01, 'USD', now() - interval '1 day', null)`,
    );
    await expect(db.query(
      `insert into private.customer_service_rates
         (plan, service, unit, zen_credits_per_unit, currency, effective_from, effective_to)
       values ('zen', 'voiceover', 'characters', 0.02, 'USD', now(), null)`,
    )).rejects.toThrow(/conflicting key value violates exclusion constraint/i);
  });

  it('bumps config version when commercial rules change', async () => {
    const before = await db.query<{ version: number }>(
      'select version from private.billing_config_version where id = true',
    );
    await db.query(
      `insert into private.zen_topup_products
         (dodo_product_id, expected_amount_minor_units, currency, zen_credits_to_issue, active)
       values ('pdt_zen_test', 500, 'USD', 5000, false)`,
    );
    const after = await db.query<{ version: number }>(
      'select version from private.billing_config_version where id = true',
    );
    expect(after.rows[0].version).toBe(before.rows[0].version + 1);
  });
});
