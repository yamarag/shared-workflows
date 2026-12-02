import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";

// 接続先は、起動中の手元の Supabase から読む（リポジトリにキーを置かない）
function readStatusEnv(): Record<string, string> {
  const out = execFileSync("supabase", ["status", "-o", "env"], { encoding: "utf8" });
  const env: Record<string, string> = {};
  for (const line of out.split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return env;
}

const status = readStatusEnv();
const anon = createClient(status.API_URL, status.PUBLISHABLE_KEY, {
  auth: { persistSession: false },
});

test("ログインしていない利用者には notes が見えない", async () => {
  const { data, error } = await anon.from("notes").select("*");
  expect(error).toBeNull();
  expect(data).toEqual([]);
});
