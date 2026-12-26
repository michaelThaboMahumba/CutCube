import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';

export const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

export function loadMigrations(dir = MIGRATIONS_DIR): { name: string; sql: string }[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
}

/** Minimal stand-in for the Supabase-provided auth schema on a fresh Postgres. */
export async function bootstrapAuth(db: PGlite): Promise<void> {
  await db.exec(`
    create schema if not exists auth;
    create table if not exists auth.users (
      id uuid primary key,
      email text,
      is_anonymous boolean not null default true,
      raw_app_meta_data jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now()
    );
    create or replace function auth.uid()
    returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create or replace function auth.jwt()
    returns jsonb language sql stable
    as $$ select coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb $$;

    create schema if not exists extensions;

    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then
        create role anon nologin noinherit;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then
        create role authenticated nologin noinherit;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then
        create role service_role nologin noinherit bypassrls;
      end if;
    end $$;

    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    grant execute on function auth.jwt() to anon, authenticated, service_role;
    grant select on auth.users to service_role;
    grant all on schema public to service_role;
    alter default privileges in schema public grant all on tables to service_role;
    alter default privileges in schema public grant all on functions to service_role;
  `);
}

/** Mimics Supabase's full service_role access for server-side RPCs. */
export async function grantAllToServiceRole(db: PGlite): Promise<void> {
  await db.exec(`
    grant usage on schema private to service_role;
    grant all on all tables in schema public, private to service_role;
    grant all on all functions in schema public, private to service_role;
    grant all on all sequences in schema public, private to service_role;
  `);
}

export async function createSchemaDb(): Promise<PGlite> {
  const db = new PGlite({ extensions: { btree_gist } });
  await bootstrapAuth(db);
  for (const migration of loadMigrations()) {
    await db.exec(migration.sql);
  }
  await grantAllToServiceRole(db);
  return db;
}

/** Applies only the first N migrations (in order) for migration-safety tests. */
export async function createSchemaDbUpTo(count: number): Promise<PGlite> {
  const db = new PGlite({ extensions: { btree_gist } });
  await bootstrapAuth(db);
  for (const migration of loadMigrations().slice(0, count)) {
    await db.exec(migration.sql);
  }
  return db;
}

export async function addUser(
  db: PGlite,
  id: string,
  opts?: { email?: string; anonymous?: boolean },
): Promise<void> {
  await db.query(
    'insert into auth.users (id, email, is_anonymous) values ($1, $2, $3)',
    [id, opts?.email ?? null, opts?.anonymous ?? false],
  );
}

export async function asUser(
  db: PGlite,
  userId: string | null,
  isAnonymous = false,
): Promise<void> {
  await db.exec(`set role ${userId ? 'authenticated' : 'anon'}`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId ?? '']);
  await db.query(
    `select set_config('request.jwt.claims', $1, false)`,
    [JSON.stringify(
      userId ? { sub: userId, role: 'authenticated', is_anonymous: isAnonymous } : { role: 'anon' },
    )],
  );
}

export async function asServiceRole(db: PGlite): Promise<void> {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  await db.exec('set role service_role');
}

export async function asBillingRole(db: PGlite): Promise<void> {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  await db.exec('set role cutcube_billing');
}

export async function resetRole(db: PGlite): Promise<void> {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
}
