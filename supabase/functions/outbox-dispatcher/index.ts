import { createSqlClient, createSqlRepo, type SqlRepo } from '../_shared/db.ts';
import { type Env, readEnv } from '../_shared/env.ts';
import { json } from '../_shared/http.ts';

export interface DispatcherDeps {
  env: Env;
  repo: SqlRepo;
  fetchImpl?: typeof fetch;
}

/** At-least-once outbox delivery. Consumers deduplicate on `event_id`. */
export async function handle(req: Request, deps: DispatcherDeps): Promise<Response> {
  const expectedToken = deps.env.OUTBOX_DISPATCH_TOKEN;
  if (!expectedToken) return new Response('Dispatcher is not configured', { status: 503 });
  if (req.headers.get('Authorization') !== `Bearer ${expectedToken}`) {
    return new Response('Unauthorized', { status: 401 });
  }

  const events = await deps.repo.claimOutboxBatch(50);
  const target = deps.env.OUTBOX_CONSUMER_URL;
  const fetchImpl = deps.fetchImpl ?? fetch;
  let delivered = 0;
  let failed = 0;

  for (const event of events) {
    try {
      if (target) {
        const response = await fetchImpl(target, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            event_id: event.event_id,
            type: event.event_type,
            aggregate_type: event.aggregate_type,
            aggregate_id: event.aggregate_id,
            payload: event.payload,
          }),
        });
        if (!response.ok) throw new Error(`Consumer returned ${response.status}`);
      }
      await deps.repo.completeOutboxEvent(Number(event.id));
      delivered++;
    } catch (error) {
      const delay = Math.min(1800, 5 * Math.pow(2, Math.min(event.attempts, 8)));
      await deps.repo.failOutboxEvent(
        Number(event.id),
        new Date(Date.now() + delay * 1000).toISOString(),
        error instanceof Error ? error.message : String(error),
      );
      failed++;
    }
  }
  return json({ claimed: events.length, delivered, failed });
}

if (import.meta.main) {
  const env = readEnv();
  const dbUrl = env.SUPABASE_DB_URL;
  if (!dbUrl) throw new Error('SUPABASE_DB_URL is required by outbox-dispatcher');
  Deno.serve((req) => handle(req, { env, repo: createSqlRepo(createSqlClient(dbUrl)) }));
}
