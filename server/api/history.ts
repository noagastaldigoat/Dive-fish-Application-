import { historyHandler } from '../lib/handlers.js';

// GET /api/history?spot=olowalu
export function GET(request: Request): Promise<Response> {
  return historyHandler(request);
}
