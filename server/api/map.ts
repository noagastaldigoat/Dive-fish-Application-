import { mapHandler } from '../lib/handlers.js';

export function GET(req: Request): Promise<Response> {
  return mapHandler(req);
}
