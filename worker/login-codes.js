// One Durable Object holds every login code for the site. Cloudflare runs it in one place, one step at a time,
// which is what makes "never the same code twice" and "used once" certain. KV can't promise either.
import { DurableObject } from 'cloudflare:workers';
import { CodeBook } from './code-book.js';

const HOUR = 3600_000;

export class LoginCodes extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      let hashKey = await ctx.storage.get('hash-key');
      if (!hashKey) { hashKey = crypto.getRandomValues(new Uint8Array(32)); await ctx.storage.put('hash-key', hashKey); }
      this.book = new CodeBook(ctx.storage.sql, { hashKey, appPrefix: env.APP_CODE_PREFIX || 'JTT' });
    });
  }
  async issue(email, kind) {
    const result = await this.book.issue(email, kind);
    if (result.code && (await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + HOUR);
    return result;
  }
  redeem(email, slot, code) { return this.book.redeem(email, slot, code); }
  cancel(email, slot) { return this.book.cancel(email, slot); }
  async alarm() { if (this.book.purge() > 0) await this.ctx.storage.setAlarm(Date.now() + HOUR); }
}
