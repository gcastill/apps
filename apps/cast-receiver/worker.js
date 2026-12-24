const recentLogs = [];
const MAX_LOGS = 100;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/log' && request.method === 'POST') {
      try {
        const text = await request.text();
        let entry;
        try {
          entry = JSON.parse(text);
        } catch {
          entry = { raw: text };
        }
        const record = { ts: new Date().toISOString(), ...entry };
        console.log('[CAST_LOG]', JSON.stringify(record));
        recentLogs.push(record);
        if (recentLogs.length > MAX_LOGS) recentLogs.shift();
      } catch (err) {
        console.error('[CAST_LOG_ERR]', String(err));
      }
      return new Response('ok', {
        status: 200,
        headers: { 'cache-control': 'no-store' },
      });
    }

    if (url.pathname === '/api/logs' && request.method === 'GET') {
      return new Response(JSON.stringify(recentLogs, null, 2), {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'cache-control': 'no-store',
        },
      });
    }

    return env.ASSETS.fetch(request);
  },
};
