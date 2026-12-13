/**
 * TKoC sync: a tiny shared store for the latest Spy on Province per province.
 *
 *   GET  /sops                    list every shared report (no text)
 *   GET  /sops/<kingdom>/<name>   one report, with its text
 *   PUT  /sops                    save or replace a report
 *
 * Every request needs "Authorization: Bearer <sha-256 hex of the passphrase>".
 * The passphrase itself is the PASSPHRASE secret; it is never in this repo.
 */

const MAX_TEXT = 10000;

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      return await route(request, env, cors);
    } catch (err) {
      console.error(err);
      return json({ error: 'Server error' }, 500, cors);
    }
  },
};

async function route(request, env, cors) {
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] !== 'sops') return json({ error: 'Not found' }, 404, cors);
  if (!env.PASSPHRASE) return json({ error: 'Server has no passphrase set' }, 500, cors);
  if (!(await authorised(request, env))) return json({ error: 'Wrong passphrase' }, 401, cors);

  if (request.method === 'GET' && parts.length === 1) {
    const sops = [];
    let cursor;
    do {
      const page = await env.SOPS.list({ prefix: 'sop:', cursor });
      for (const k of page.keys) if (k.metadata) sops.push(k.metadata);
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    return json({ sops }, 200, cors);
  }

  if (request.method === 'GET' && parts.length === 3) {
    const { value, metadata } = await env.SOPS.getWithMetadata(keyFor(parts[1], parts[2]));
    if (value === null) return json({ error: 'No shared report for that province' }, 404, cors);
    return json({ ...metadata, text: value }, 200, cors);
  }

  if (request.method === 'PUT' && parts.length === 1) {
    const body = await request.json().catch(() => null);
    const problem = validate(body);
    if (problem) return json({ error: problem }, 400, cors);
    const meta = {
      name: body.name.trim(),
      kingdom: body.kingdom,
      race: String(body.race || '').slice(0, 20),
      savedBy: String(body.savedBy || '').trim().slice(0, 40),
      savedAt: new Date().toISOString(),
    };
    await env.SOPS.put(keyFor(meta.kingdom, meta.name), body.text, { metadata: meta });
    return json(meta, 200, cors);
  }

  return json({ error: 'Not found' }, 404, cors);
}

// A province is identified by its kingdom number and name, which never change.
const keyFor = (kingdom, name) => `sop:${Number(kingdom)}:${String(name).trim().toLowerCase()}`;

function validate(body) {
  if (!body || typeof body !== 'object') return 'Body must be JSON';
  if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 64) return 'Missing or over-long province name';
  if (!Number.isInteger(body.kingdom) || body.kingdom < 0 || body.kingdom > 99999) return 'Missing kingdom number';
  if (typeof body.text !== 'string' || !body.text.trim()) return 'Missing report text';
  if (body.text.length > MAX_TEXT) return 'Report text is too long';
  return null;
}

async function sha256Hex(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function authorised(request, env) {
  const given = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').toLowerCase();
  const expected = await sha256Hex(env.PASSPHRASE);
  if (given.length !== expected.length) return false;
  let diff = 0; // compare every character so timing says nothing about where they differ
  for (let i = 0; i < expected.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim());
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors },
  });
}
