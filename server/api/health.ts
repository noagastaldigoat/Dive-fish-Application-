import { healthHandler } from '../lib/handlers.js';

// GET /api/health  (database connectivity, no secrets)
export function GET(): Promise<Response> {
  return healthHandler();
}
