import type { IncomingMessage, ServerResponse } from 'http';
import { createApp } from '../server/app';

const app = createApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const rawUrl = req.url || '/';
  if (rawUrl.startsWith('/api/index')) {
    const u = new URL(rawUrl, 'http://localhost');
    const p = u.searchParams.get('__path');
    if (p !== null) {
      u.searchParams.delete('__path');
      const qs = u.searchParams.toString();
      req.url = `/api/${p}${qs ? `?${qs}` : ''}`;
    }
  }
  return app(req as any, res as any);
}
