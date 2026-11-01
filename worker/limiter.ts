import { DurableObject } from "cloudflare:workers";

export class JoinLimiter extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS attempts (at INTEGER NOT NULL)");
    });
  }

  async attempt(max: number, windowMs: number): Promise<boolean> {
    const now = Date.now();
    this.ctx.storage.sql.exec("DELETE FROM attempts WHERE at < ?", now - windowMs);
    const row = this.ctx.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM attempts").one();
    if (Number(row.n) >= max) return false;
    this.ctx.storage.sql.exec("INSERT INTO attempts (at) VALUES (?)", now);
    return true;
  }
}
