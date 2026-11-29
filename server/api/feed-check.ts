import { runFeedCheck } from '../lib/feedCheck.js';

// GET /api/feed-check  (preview deployments only)
export async function GET(): Promise<Response> {
  if (process.env.VERCEL_ENV === 'production') return new Response('Not found', { status: 404 });
  return new Response(JSON.stringify(await runFeedCheck(), null, 1), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
