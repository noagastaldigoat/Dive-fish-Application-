import { windHandler } from '../lib/handlers.js';

export function GET(req: Request): Promise<Response> {
  return windHandler(req);
}
