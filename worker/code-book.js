// The rules for login codes. No network and no Cloudflare calls in here, so it can be tested on its own.
//  - every login gets a new code, and asking again kills the old one
//  - no code is ever given to two people at once, or given out again within a day
//  - a code works once, for one person, and dies after a few wrong guesses or when its time is up
//  - people can only ask for so many codes
// Codes and email addresses are stored as keyed hashes, so neither can be read back.

export const RULES = {
  ttl: { login: 300, signup: 300, app: 120 },  // seconds a code lasts
  tries: { login: 5, signup: 5, app: 1 },      // wrong guesses before it dies
  cooldown: 30,                                // seconds between codes for one person
  perWindow: 5, window: 900,                   // codes per person in 15 minutes
  signupsPerHour: 100,                         // whole site; logins are not affected
  reuseAfter: 86400,                           // seconds before a code may be given out again
};
const CLEAR = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  // no I, O, 0 or 1

export class CodeBook {
  constructor(sql, { hashKey, now = Date.now, draw, appPrefix = 'JTT' }) {
    this.sql = sql; this.now = now; this.hashKey = hashKey;
    this.draw = draw || (kind => kind === 'app' ? appPrefix + this.randomFrom(CLEAR, 12) : this.randomFrom('0123456789', 6));
    sql.exec('CREATE TABLE IF NOT EXISTS live (who TEXT PRIMARY KEY, code TEXT NOT NULL, kind TEXT NOT NULL, tries INTEGER NOT NULL, expires INTEGER NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS recent (code TEXT PRIMARY KEY, until INTEGER NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS sends (who TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL)');
  }

  // Makes a code. Returns { code, expiresIn }, or { reason, seconds? } when the person has to wait.
  async issue(email, kind) {
    const who = await this.hash(`who:${slotOf(kind)}:${email}`);
    for (let n = 0; n < 200; n++) {
      const limited = this.limit(who, kind); if (limited) return limited;
      const code = this.draw(kind), hashed = await this.hash(`code:${code}`);
      // From here to the return nothing waits, so two requests can't both pass the checks.
      const late = this.limit(who, kind); if (late) return late;
      const now = this.now();
      if (this.rows('SELECT 1 FROM recent WHERE code = ? AND until > ?', hashed, now).length) continue;
      this.sql.exec('INSERT OR REPLACE INTO recent (code, until) VALUES (?, ?)', hashed, now + RULES.reuseAfter * 1000);
      this.sql.exec('INSERT OR REPLACE INTO live (who, code, kind, tries, expires) VALUES (?, ?, ?, ?, ?)', who, hashed, kind, RULES.tries[kind], now + RULES.ttl[kind] * 1000);
      this.sql.exec('INSERT INTO sends (who, kind, at) VALUES (?, ?, ?)', who, kind, now);
      return { code, expiresIn: RULES.ttl[kind] };
    }
    return { reason: 'busy' };
  }

  // Uses a code. slot is 'web' for logins and sign-ups, 'app' for app codes.
  async redeem(email, slot, code) {
    const who = await this.hash(`who:${slot}:${email}`), hashed = await this.hash(`code:${code}`);
    // Nothing waits below, so a code can't be used twice by requests that arrive together.
    const [row] = this.rows('SELECT code, kind, tries, expires FROM live WHERE who = ?', who);
    if (!row) return { ok: false, reason: 'expired' };
    if (row.expires <= this.now()) { this.drop(who); return { ok: false, reason: 'expired' }; }
    if (row.code !== hashed) {
      const left = row.tries - 1;
      if (left > 0) this.sql.exec('UPDATE live SET tries = ? WHERE who = ?', left, who); else this.drop(who);
      return { ok: false, reason: 'wrong', left };
    }
    this.drop(who);
    return { ok: true, kind: row.kind };
  }

  // Withdraws a code whose email could not be sent, and doesn't count it against the person.
  async cancel(email, slot) {
    const who = await this.hash(`who:${slot}:${email}`);
    this.drop(who);
    this.sql.exec('DELETE FROM sends WHERE who = ? AND at = (SELECT MAX(at) FROM sends WHERE who = ?)', who, who);
  }

  limit(who, kind) {
    const now = this.now();
    const mine = this.rows('SELECT at FROM sends WHERE who = ? AND at > ? ORDER BY at DESC', who, now - RULES.window * 1000);
    if (mine.length) {
      const ready = mine[0].at + RULES.cooldown * 1000;
      if (ready > now) return { reason: 'wait', seconds: Math.ceil((ready - now) / 1000) };
    }
    if (mine.length >= RULES.perWindow) return { reason: 'limit', seconds: Math.ceil((mine.at(-1).at + RULES.window * 1000 - now) / 1000) };
    if (kind === 'signup' && this.rows("SELECT COUNT(*) AS n FROM sends WHERE kind = 'signup' AND at > ?", now - 3600_000)[0].n >= RULES.signupsPerHour) return { reason: 'busy' };
    return null;
  }

  // Clears finished records and returns how many are left.
  purge() {
    const now = this.now();
    this.sql.exec('DELETE FROM live WHERE expires <= ?', now);
    this.sql.exec('DELETE FROM recent WHERE until <= ?', now);
    this.sql.exec('DELETE FROM sends WHERE at <= ?', now - 3600_000);
    return this.rows('SELECT (SELECT COUNT(*) FROM live) + (SELECT COUNT(*) FROM recent) + (SELECT COUNT(*) FROM sends) AS n')[0].n;
  }

  drop(who) { this.sql.exec('DELETE FROM live WHERE who = ?', who); }
  rows(query, ...args) { return this.sql.exec(query, ...args).toArray(); }

  // Picks characters evenly: bytes past the last full multiple are thrown away.
  randomFrom(chars, length) {
    const limit = 256 - (256 % chars.length); let out = '';
    while (out.length < length) for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) if (b < limit && out.length < length) out += chars[b % chars.length];
    return out;
  }

  async hash(text) {
    this.key ||= crypto.subtle.importKey('raw', this.hashKey, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', await this.key, new TextEncoder().encode(text)));
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }
}

const slotOf = kind => kind === 'app' ? 'app' : 'web';
