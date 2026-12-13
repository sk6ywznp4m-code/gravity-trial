import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setup, teardown, type TestCtx } from "./helpers.js";

describe("раздача Mini App из API", () => {
  let ctx: TestCtx;
  const dir = mkdtempSync(join(tmpdir(), "form-web-"));

  beforeAll(async () => {
    writeFileSync(join(dir, "index.html"), "<!doctype html><title>FORM</title>");
    mkdirSync(join(dir, "assets"));
    writeFileSync(join(dir, "assets", "app-abc123.js"), "console.log(1)");
    ctx = await setup({ WEB_DIST_DIR: dir });
  });
  afterAll(async () => {
    await teardown(ctx);
    rmSync(dir, { recursive: true, force: true });
  });

  it("отдаёт index.html без кэша и разрешает встраивание только в Telegram", async () => {
    const res = await ctx.app.inject({ url: "/", headers: { accept: "text/html" } });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("FORM");
    expect(res.headers["cache-control"]).toBe("no-cache");
    expect(res.headers["x-frame-options"]).toBeUndefined();
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'self' https://web.telegram.org");
  });

  it("неизвестный путь страницы ведёт в приложение (SPA)", async () => {
    const res = await ctx.app.inject({ url: "/nutrition", headers: { accept: "text/html" } });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("FORM");
  });

  it("статические файлы кэшируются надолго", async () => {
    const res = await ctx.app.inject({ url: "/assets/app-abc123.js" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toContain("immutable");
  });

  it("API-маршруты не перехватываются приложением", async () => {
    const res = await ctx.app.inject({ url: "/v1/nope", headers: { accept: "text/html" } });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: "not_found", message: "Route not found" } });
    expect((await ctx.app.inject({ url: "/v1/health" })).statusCode).toBe(200);
  });
});
