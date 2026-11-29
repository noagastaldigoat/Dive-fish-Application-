import { ingestHandler } from '../lib/handlers.js';

// GET /api/ingest  (Supabase pg_cron, every 15 min, Bearer token from Vault)
export function GET(request: Request): Promise<Response> {
  return ingestHandler(request);
}
