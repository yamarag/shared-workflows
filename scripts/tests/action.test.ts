import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const read = (name: string) => readFileSync(resolve(import.meta.dirname, "../release", name), "utf8");

describe("スクリプトの置き場所を返すアクション", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "action-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it.each([
    "/home/runner/work/_actions/a b/scripts/release",
    // \a や \n を、特別な文字に変えない
    String.raw`D:\a\_actions\new\scripts\release`,
  ])("置き場所をそのまま返す：%s", (path) => {
    const run = read("action.yml").match(/^ {6}run: (.+)$/m)?.[1] ?? "exit 1";
    const output = join(dir, "output");
    const { status } = spawnSync("bash", ["-e", "-c", run], {
      env: { PATH: process.env.PATH, GITHUB_ACTION_PATH: path, GITHUB_OUTPUT: output },
    });
    expect(status).toBe(0);
    expect(readFileSync(output, "utf8")).toBe(`path=${path}\n`);
  });
});

it("スクリプトは依存パッケージを使わない（bun install をしない仕事でも動かすため）", () => {
  const sources = ["release.ts", "lib.ts"].flatMap((name) =>
    [...read(name).matchAll(/\bfrom "([^"]+)"/g)].map((match) => match[1]),
  );
  expect(sources).not.toHaveLength(0);
  expect(sources.filter((from) => !from.startsWith("node:") && from !== "./lib")).toEqual([]);
});
