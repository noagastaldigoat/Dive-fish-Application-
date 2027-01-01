import { snapshotHandler } from '../lib/handlers.js';

// GET /api/snapshot  (Supabase pg_cron, hourly at :07, Bearer token from Vault)
export function GET(request: Request): Promise<Response> {
  return snapshotHandler(request);
}
