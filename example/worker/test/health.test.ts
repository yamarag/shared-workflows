import { SELF } from "cloudflare:test";

test("GET /health は ok を返す", async () => {
  const res = await SELF.fetch("https://example.com/health");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});
