// Rules for login codes. Run: node --test worker/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { CodeBook, RULES } from '../code-book.js';

// Same shape as a Durable Object's storage.sql, backed by a real SQLite database in memory.
function fakeSql() {
  const db = new DatabaseSync(':memory:');
  return { exec(q, ...args) {
    const st = db.prepare(q); const rows = /^\s*select/i.test(q) ? st.all(...args) : (st.run(...args), []);
    return { toArray: () => rows };
  } };
}
function book(opts = {}) {
  const clock = { now: 1_800_000_000_000 };
  const b = new CodeBook(fakeSql(), { hashKey: new Uint8Array(32).fill(7), now: () => clock.now, ...opts });
  return { b, clock };
}
const wait = (clock, seconds) => { clock.now += seconds * 1000; };

test('a code is six digits and logs the right person in', async () => {
  const { b } = book(); const r = await b.issue('a@example.com', 'login');
  assert.match(r.code, /^\d{6}$/);
  assert.deepEqual(await b.redeem('a@example.com', 'web', r.code), { ok: true, kind: 'login' });
});

test('a code works once only', async () => {
  const { b } = book(); const { code } = await b.issue('a@example.com', 'login');
  assert.equal((await b.redeem('a@example.com', 'web', code)).ok, true);
  assert.equal((await b.redeem('a@example.com', 'web', code)).ok, false);
});

test('fifty tries with the same code at the same moment give one login', async () => {
  const { b } = book(); const { code } = await b.issue('a@example.com', 'login');
  const all = await Promise.all(Array.from({ length: 50 }, () => b.redeem('a@example.com', 'web', code)));
  assert.equal(all.filter(r => r.ok).length, 1);
});

test('asking again gives a different code and kills the old one', async () => {
  const { b, clock } = book(); const first = await b.issue('a@example.com', 'login'); wait(clock, RULES.cooldown);
  const second = await b.issue('a@example.com', 'login');
  assert.notEqual(first.code, second.code);
  assert.equal((await b.redeem('a@example.com', 'web', first.code)).ok, false);
  assert.equal((await b.redeem('a@example.com', 'web', second.code)).ok, true);
});

test('two people never hold the same code at once, even when the random numbers repeat', async () => {
  const feed = ['111111', '111111', '111111', '222222', '222222', '333333']; let i = 0;
  const { b } = book({ draw: () => feed[i++] });
  const codes = [];
  for (const who of ['a', 'b', 'c']) codes.push((await b.issue(`${who}@example.com`, 'login')).code);
  assert.deepEqual(codes, ['111111', '222222', '333333']);
});

test('two people asking at the same instant still get different codes', async () => {
  const feed = ['444444', '444444', '555555', '666666']; let i = 0;
  const { b } = book({ draw: () => feed[i++] });
  const [x, y] = await Promise.all([b.issue('a@example.com', 'login'), b.issue('b@example.com', 'login')]);
  assert.notEqual(x.code, y.code);
});

test('a used code is not given out again for a day', async () => {
  const feed = ['777777', '777777', '888888', '777777']; let i = 0;
  const { b, clock } = book({ draw: () => feed[i++] });
  const one = await b.issue('a@example.com', 'login'); await b.redeem('a@example.com', 'web', one.code); wait(clock, 3600);
  assert.equal((await b.issue('a@example.com', 'login')).code, '888888');
  wait(clock, RULES.reuseAfter);
  assert.equal((await b.issue('b@example.com', 'login')).code, '777777');
});

test("one person's code does not work for someone else", async () => {
  const { b } = book(); const { code } = await b.issue('a@example.com', 'login'); await b.issue('b@example.com', 'login');
  assert.equal((await b.redeem('b@example.com', 'web', code)).ok, false);
  assert.equal((await b.redeem('a@example.com', 'web', code)).ok, true);
});

test('a code stops working after five minutes', async () => {
  const { b, clock } = book(); const { code } = await b.issue('a@example.com', 'login');
  wait(clock, RULES.ttl.login + 1);
  assert.equal((await b.redeem('a@example.com', 'web', code)).reason, 'expired');
});

test('five wrong guesses kill the code, also when they arrive together', async () => {
  const { b } = book({ draw: () => '123456' }); await b.issue('a@example.com', 'login');
  const wrong = await Promise.all(Array.from({ length: 5 }, (_, n) => b.redeem('a@example.com', 'web', `00000${n}`)));
  assert.deepEqual(wrong.map(r => r.left).sort(), [0, 1, 2, 3, 4]);
  assert.equal((await b.redeem('a@example.com', 'web', '123456')).ok, false);
});

test('a wrong guess in the last minute is handled like any other', async () => {
  const { b, clock } = book({ draw: () => '123456' }); await b.issue('a@example.com', 'login'); wait(clock, RULES.ttl.login - 5);
  assert.equal((await b.redeem('a@example.com', 'web', '000000')).left, 4);
  assert.equal((await b.redeem('a@example.com', 'web', '123456')).ok, true);
});

test('codes are limited: a short wait between them and five in fifteen minutes', async () => {
  const { b, clock } = book(); assert.ok((await b.issue('a@example.com', 'login')).code);
  const tooSoon = await b.issue('a@example.com', 'login'); assert.equal(tooSoon.reason, 'wait'); assert.ok(tooSoon.seconds > 0);
  for (let n = 1; n < RULES.perWindow; n++) { wait(clock, RULES.cooldown); assert.ok((await b.issue('a@example.com', 'login')).code); }
  wait(clock, RULES.cooldown); assert.equal((await b.issue('a@example.com', 'login')).reason, 'limit');
  assert.ok((await b.issue('b@example.com', 'login')).code, 'other people are not affected');
  wait(clock, RULES.window); assert.ok((await b.issue('a@example.com', 'login')).code);
});

test('five requests at the same instant send one email', async () => {
  const { b } = book(); const all = await Promise.all(Array.from({ length: 5 }, () => b.issue('a@example.com', 'login')));
  assert.equal(all.filter(r => r.code).length, 1);
});

test('a flood of sign-ups is capped, and people with accounts can still log in', async () => {
  const { b } = book(); let ok = 0;
  for (let n = 0; n < RULES.signupsPerHour + 20; n++) if ((await b.issue(`new${n}@example.com`, 'signup')).code) ok++;
  assert.equal(ok, RULES.signupsPerHour);
  assert.ok((await b.issue('member@example.com', 'login')).code);
});

test('app codes are separate from web codes and get one try', async () => {
  const { b } = book(); const web = await b.issue('a@example.com', 'login'); const app = await b.issue('a@example.com', 'app');
  assert.match(app.code, /^JTT[A-HJ-NP-Z2-9]{12}$/);
  assert.equal((await b.redeem('a@example.com', 'web', app.code)).ok, false);
  assert.equal((await b.redeem('a@example.com', 'app', 'JTTAAAAAAAAAAAA')).ok, false);
  assert.equal((await b.redeem('a@example.com', 'app', app.code)).ok, false);
  assert.equal((await b.redeem('a@example.com', 'web', web.code)).ok, true);
});

test('if the email fails, its code is withdrawn and the person can ask again straight away', async () => {
  const { b } = book(); const { code } = await b.issue('a@example.com', 'login'); await b.cancel('a@example.com', 'web');
  assert.equal((await b.redeem('a@example.com', 'web', code)).ok, false);
  assert.ok((await b.issue('a@example.com', 'login')).code);
});

test('neither codes nor email addresses are stored in readable form', async () => {
  const sql = fakeSql(); const b = new CodeBook(sql, { hashKey: new Uint8Array(32).fill(7), now: () => 1 });
  const { code } = await b.issue('a@example.com', 'login');
  const all = JSON.stringify(['live', 'recent', 'sends'].map(t => sql.exec(`SELECT * FROM ${t}`).toArray()));
  assert.ok(!all.includes(code)); assert.ok(!all.includes('example.com'));
});

test('old records are cleared out', async () => {
  const { b, clock } = book(); await b.issue('a@example.com', 'login'); wait(clock, RULES.reuseAfter + 1);
  assert.equal(b.purge(), 0);
});

test('digits are evenly spread', async () => {
  const { b } = book(); const n = Array(10).fill(0);
  for (let i = 0; i < 20000; i++) for (const d of b.randomFrom('0123456789', 6)) n[d]++;
  for (const c of n) assert.ok(Math.abs(c - 12000) < 600, `digit count ${c}`);
});
