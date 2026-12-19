// The site's end of the link to the Login Mailer on the VPS. The VPS connects in, proves who it is by signing the
// site's name and the time, then waits for codes to send. Only its public key is kept here, which is not a secret.
import { DurableObject } from 'cloudflare:workers';

const FRESH = 60_000, ANSWER_WITHIN = 25_000;
const bytes = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

// Returns the signed time, or null if this isn't our VPS.
export async function readPass(header, publicKey, host, now = Date.now()) {
  const [, time, sig] = /^Mailer (\d{13})\.([A-Za-z0-9_-]{86})$/.exec(header || '') || [];
  if (!time || !publicKey || Math.abs(now - Number(time)) > FRESH) return null;
  try {
    const key = await crypto.subtle.importKey('raw', bytes(publicKey), { name: 'Ed25519' }, false, ['verify']);
    const ok = await crypto.subtle.verify({ name: 'Ed25519' }, key, bytes(sig), new TextEncoder().encode(`login-mailer|v1|${host}|${time}`));
    return ok ? Number(time) : null;
  } catch { return null; }
}

export async function openMailLink(request, env) {
  const no = () => new Response('Not found', { status: 404 });
  if (!env.MAIL_LINK_KEY || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return no();
  const time = await readPass(request.headers.get('Authorization'), env.MAIL_LINK_KEY, env.MAIL_LINK_HOST);
  return time ? link(env).fetch(new Request('https://link/', { headers: { Upgrade: 'websocket', 'X-Pass-Time': String(time) } })) : no();
}

const link = env => env.MAIL_LINK.get(env.MAIL_LINK.idFromName('link'));

// Gives a code to the VPS to send. reason is 'offline' when the VPS isn't there.
export async function mailCode(env, kind, to, code) {
  if (!env.MAIL_LINK_KEY) return { ok: false, reason: 'offline' };
  try { return await link(env).send({ kind, to, code }); } catch (e) { console.error('Mail link:', e); return { ok: false, reason: 'offline' }; }
}

export class MailLink extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.waiting = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  async fetch(request) {
    // Each signed pass opens one connection only, so a copied pass is useless
    const time = Number(request.headers.get('X-Pass-Time'));
    if (!(time > ((await this.ctx.storage.get('last-pass')) || 0))) return new Response('Not found', { status: 404 });
    await this.ctx.storage.put('last-pass', time);
    for (const old of this.ctx.getWebSockets()) try { old.close(1000, 'replaced'); } catch {}
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }
  async send(job) {
    const ws = this.ctx.getWebSockets().filter(s => s.readyState === WebSocket.OPEN).at(-1);
    if (!ws) return { ok: false, reason: 'offline' };
    const id = crypto.randomUUID();
    const answer = new Promise(done => {
      const timer = setTimeout(() => { this.waiting.delete(id); done({ ok: false, reason: 'offline' }); }, ANSWER_WITHIN);
      this.waiting.set(id, r => { clearTimeout(timer); this.waiting.delete(id); done(r); });
    });
    try { ws.send(JSON.stringify({ id, ...job })); } catch { this.waiting.get(id)?.({ ok: false, reason: 'offline' }); }
    return answer;
  }
  webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > 1024) return;
    let r; try { r = JSON.parse(message); } catch { return; }
    this.waiting.get(r?.id)?.({ ok: r.ok === true, reason: String(r.reason || '').slice(0, 20) });
  }
  webSocketClose(ws, code) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch {} }
  webSocketError() {}
}
