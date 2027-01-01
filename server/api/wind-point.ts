import { windPointHandler } from '../lib/handlers.js';

export function GET(req: Request): Promise<Response> {
  return windPointHandler(req);
}
