// Runs the real login service on this PC and logs in through it. Nothing is sent or published.
//   node worker/test/service.mjs [path to wrangler.js]
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const WRANGLER = process.argv[2] || path.join(DIR, 'node_modules/wrangler/bin/wrangler.js');
const PORT = 8971, BASE = `http://127.0.0.1:${PORT}`, state = mkdtempSync(path.join(tmpdir(), 'login-test-'));
let log = '', bad = 0, n = 0;
const dev = spawn(process.execPath, [WRANGLER, 'dev', '--local', '--port', String(PORT), '--persist-to', state], { cwd: DIR, env: { ...process.env, CI: '1', NO_COLOR: '1' } });
dev.stdout.on('data', d => log += d); dev.stderr.on('data', d => log += d);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const check = (ok, name, extra = '') => { n++; if (!ok) bad++; console.log(ok ? 'OK  ' : 'FAIL', name, ok ? '' : extra); };
const post = async (p, body, token) => { const r = await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: JSON.stringify(body) }); return { s: r.status, ...(await r.json()) }; };
// The local email stand-in writes each message to a file and prints where.
const mails = () => [...log.matchAll(/^Email: (.+\.eml)\s*$/gm)].map(m => m[1]).filter(f => existsSync(f));
const lastCode = async (before, re) => { for (let i = 0; i < 40; i++) { const m = mails(); if (m.length > before) { const c = readFileSync(m.at(-1), 'utf8').match(re); if (c) return c[1]; } await sleep(100); } return null; };
const SIX = />(\d{6})</, APP = />((?:JTT|SVT)[A-Z0-9]{12})</;
try {
  for (let i = 0; i < 150 && !/Ready on/.test(log); i++) await sleep(200);
  const who = 'person@example.com';
  check((await post('/api/auth/send-code', { email: who })).s === 403, 'no account, no code');
  let m = mails().length; const up = await post('/api/auth/signup', { email: who }); check(up.s === 200, 'sign-up sends a code', JSON.stringify(up) + log.slice(-600));
  const c1 = await lastCode(m, SIX); check(/^\d{6}$/.test(c1 || ''), 'the email holds a six-digit code', log.slice(-900));
  check((await post('/api/auth/signup', { email: who })).s === 429, 'asking again at once has to wait');
  const wrong = await post('/api/auth/verify-code', { email: who, code: c1 === '000000' ? '000001' : '000000' }); check(wrong.s === 401 && wrong.attemptsLeft === 4, 'a wrong code is refused', JSON.stringify(wrong));
  const many = await Promise.all(Array.from({ length: 12 }, () => post('/api/auth/verify-code', { email: who, code: c1 })));
  check(many.filter(r => r.ok).length === 1, 'the same code sent twelve times at once logs in once', JSON.stringify(many.map(r => r.s)));
  const token = many.find(r => r.ok)?.token; check(token?.length === 64, 'the login gives a session');
  const ses = await (await fetch(BASE + '/api/auth/session', { headers: { Authorization: `Bearer ${token}` } })).json(); check(ses.valid && ses.email === who && ses.role === 'user', 'the session is valid', JSON.stringify(ses));
  check((await post('/api/auth/verify-code', { email: who, code: c1 })).s === 401, 'the used code is dead');
  check((await post('/api/auth/signup', { email: who })).s === 409, 'the account now exists');
  const soon = await post('/api/auth/send-code', { email: who }); check(soon.s === 429 && /seconds/.test(soon.error), 'a new login code has to wait a little', JSON.stringify(soon));
  m = mails().length; const ac = await post('/api/auth/app-code', {}, token); check(ac.s === 200 && ac.expiresIn === 120, 'app code is sent', JSON.stringify(ac));
  const a1 = await lastCode(m, APP); check(!!a1, 'the email holds an app code');
  check((await post('/api/auth/verify-code', { email: who, code: a1 })).s === 401, 'an app code does not work on the website');
  const app = await post('/api/auth/verify-app-code', { email: who, code: a1 }); check(app.ok && app.source === 'app', 'the app code logs the app in', JSON.stringify(app));
  check((await post('/api/auth/verify-app-code', { email: who, code: a1 })).s === 401, 'the app code works once');
  check((await post('/api/auth/app-code', {})).s === 401, 'no app code without a login');
  console.log('waiting out the 30 seconds between codes');
  await sleep(31000); m = mails().length; check((await post('/api/auth/send-code', { email: who })).s === 200, 'a new login gets a code'); const c2 = await lastCode(m, SIX);
  check(c2 && c2 !== c1, 'it is a different code'); check((await post('/api/auth/verify-code', { email: who, code: c2 })).ok, 'the new code works');
  check((await post('/api/auth/verify-code', { email: who, code: 123456 })).s === 401, 'a number instead of text is handled');
  const contact = await post('/api/contact', { name: 'Test', email: who, subject: 'Hello', message: 'Testing the contact form.' }); check(contact.s === 200 || contact.s === 400 && !/server/i.test(contact.error), 'the contact form still answers', JSON.stringify(contact));
  check(!/Worker error|Uncaught|TypeError/.test(log), 'no errors in the log', (log.match(/.*(Worker error|Uncaught|TypeError).*/) || [])[0]);
} catch (e) { bad++; console.log('FAIL', e.message, log.slice(-1200)); } finally {
  if (process.platform === 'win32') { try { execFileSync('taskkill', ['/PID', String(dev.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else dev.kill();
}
console.log(bad ? `${bad} of ${n} FAILED` : `ALL ${n} PASSED`); process.exit(bad ? 1 : 0);
