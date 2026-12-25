import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const workflow = (name: string) =>
  readFileSync(resolve(import.meta.dirname, "../../.github/workflows", name), "utf8");

/** 名前の付いた手順の `run: |` の中身 */
function stepScript(yaml: string, name: string): string {
  const lines = yaml.split("\n");
  const step = lines.indexOf(`      - name: ${name}`);
  const run = lines.indexOf("        run: |", step);
  if (step < 0 || run < 0) throw new Error(`手順「${name}」がありません`);
  const rest = lines.slice(run + 1);
  const end = rest.findIndex((line) => line !== "" && !line.startsWith(" ".repeat(10)));
  return (end < 0 ? rest : rest.slice(0, end)).map((line) => line.slice(10)).join("\n");
}

describe("下書きを置く手順", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "draft-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** 作り物の gh で手順を走らせる。`lookup` は、今あるリリースを尋ねられたときの答え */
  function draft(lookup: string) {
    const log = join(dir, "log");
    writeFileSync(
      join(dir, "gh"),
      `#!/bin/bash
case "$*" in
  *DELETE*|"release delete"*|"release create"*) echo "$*" >> "$LOG" ;;
  *) ${lookup} ;;
esac
`,
    );
    chmodSync(join(dir, "gh"), 0o755);
    // GitHub Actions が、shell を書いていない手順を動かすときと同じ形
    const { status, stdout } = spawnSync(
      "bash",
      ["-e", "-c", stepScript(workflow("release-tauri.yml"), "Draft the release")],
      {
        encoding: "utf8",
        env: {
          PATH: `${dir}:${process.env.PATH}`,
          LOG: log,
          GH_REPO: "owner/app",
          GITHUB_REF_NAME: "v0.2.0",
          FILES: dir,
        },
      },
    );
    const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
    return { status, stdout, calls };
  }
  const releases = (...list: { id: number; tag_name: string; draft: boolean }[]) =>
    `echo '${JSON.stringify(list)}'`;
  const create = expect.stringMatching(/^release create v0\.2\.0 --draft /);

  it("同じタグのリリースがなければ、下書きを作る", () => {
    const { status, calls } = draft(releases({ id: 1, tag_name: "v0.1.0", draft: false }));
    expect(status).toBe(0);
    expect(calls).toEqual([create]);
  });

  it("同じタグの下書きは、いくつあっても消してから作り直す", () => {
    const { status, calls } = draft(
      releases(
        { id: 3, tag_name: "v0.2.0", draft: true },
        { id: 2, tag_name: "v0.2.0", draft: true },
        { id: 1, tag_name: "v0.1.0", draft: true },
      ),
    );
    expect(status).toBe(0);
    expect(calls).toEqual([
      "api -X DELETE repos/owner/app/releases/3",
      "api -X DELETE repos/owner/app/releases/2",
      create,
    ]);
  });

  it("公開済みなら、何も変えずに失敗する", () => {
    const { status, stdout, calls } = draft(
      releases(
        { id: 2, tag_name: "v0.2.0", draft: true },
        { id: 1, tag_name: "v0.2.0", draft: false },
      ),
    );
    expect(status).not.toBe(0);
    expect(stdout).toContain("::error::v0.2.0 is already published.");
    expect(calls).toEqual([]);
  });

  it("調べるのに失敗したら、「ない」とみなさずに止まる", () => {
    const { status, calls } = draft(`echo "gh: Server Error (HTTP 502)" >&2; exit 1`);
    expect(status).not.toBe(0);
    expect(calls).toEqual([]);
  });
});

// 練習では通らない道なので、崩れても本番のタグを打つまで気づけない
describe("版を確かめる手順（本番）", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "check-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const published = "echo v0.1.0";
  // 本物の gh は、404 のとき、本文を標準出力にも出す
  const notFound = `echo '{"message":"Not Found","status":"404"}'; echo "gh: Not Found (HTTP 404)" >&2; exit 1`;

  /**
   * 作り物の git・gh・bun で手順を走らせる。`ancestor` は、タグのコミットが既定のブランチに
   * 入っているかを尋ねられたときの git の終了コード、`latest` は、公開済みの最新の版を尋ねられた
   * ときの gh の答え。尋ね方が違えば、どちらも失敗する
   */
  function check({ ancestor = 0, latest = published }: { ancestor?: number; latest?: string }) {
    const command = (name: string, body: string) => {
      writeFileSync(join(dir, name), `#!/bin/bash\n${body}\n`);
      chmodSync(join(dir, name), 0o755);
    };
    const only = (args: string, answer: string) =>
      `if [ "$*" != "${args}" ]; then echo "unexpected: $*" >&2; exit 2; fi\n${answer}`;
    command("git", only("merge-base --is-ancestor tagged-commit origin/trunk", `exit ${ancestor}`));
    command("gh", only("api repos/owner/app/releases/latest --jq .tag_name", latest));
    command("bun", `jq -nc '$ARGS.positional' --args -- "$@" > "$DIR/checked"\necho 0.2.0`);
    const { status, stdout, stderr } = spawnSync(
      "bash",
      ["-eo", "pipefail", "-c", stepScript(workflow("release-tauri.yml"), "Check the version")],
      {
        encoding: "utf8",
        env: {
          PATH: `${dir}:${process.env.PATH}`,
          DIR: dir,
          RUNNER_TEMP: dir,
          GITHUB_OUTPUT: join(dir, "output"),
          GITHUB_REPOSITORY: "owner/app",
          GITHUB_REF_NAME: "v0.2.0",
          GITHUB_SHA: "tagged-commit",
          DEFAULT_BRANCH: "trunk",
          SCRIPTS: "scripts",
          CARGO_TOML: "Cargo.toml",
          PUBLISH: "true",
        },
      },
    );
    const read = (name: string) =>
      existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "";
    return {
      status,
      stdout,
      stderr,
      checked: read("checked") ? JSON.parse(read("checked")) : null,
      output: read("output"),
    };
  }
  /** release.ts が受け取るはずの引数 */
  const checkedWith = (latest: string) =>
    ["scripts/release.ts", "check", "--cargo-toml", "Cargo.toml", "--tag", "v0.2.0", "--latest", latest];

  it("既定のブランチに入っているタグは、公開済みの最新の版と比べる", () => {
    const { status, checked, output } = check({});
    expect(status).toBe(0);
    expect(checked).toEqual(checkedWith("v0.1.0"));
    expect(output).toBe("version=0.2.0\n");
  });

  it.each([
    ["入っていない", 1],
    ["調べられない", 128],
  ])("タグのコミットが既定のブランチにあると確かめられなければ、止まる：%s", (_, ancestor) => {
    const { status, stdout, checked, output } = check({ ancestor });
    expect(status).not.toBe(0);
    expect(stdout).toContain("::error::v0.2.0 is not on trunk.");
    expect(checked).toBeNull();
    expect(output).toBe("");
  });

  it("公開済みの版がまだなければ（404）、比べる版なしで確かめる", () => {
    const { status, checked, output } = check({ latest: notFound });
    expect(status).toBe(0);
    expect(checked).toEqual(checkedWith(""));
    expect(output).toBe("version=0.2.0\n");
  });

  it.each([
    ["サーバーの失敗", "gh: Server Error (HTTP 502)"],
    ["権限がない", "gh: Resource not accessible by integration (HTTP 403)"],
    ["つながらない", "dial tcp: connect: connection refused"],
  ])("最新の版を調べるのに失敗したら、「まだない」とみなさずに止まる：%s", (_, message) => {
    const { status, stderr, checked, output } = check({
      latest: `echo "${message}" >&2; exit 1`,
    });
    expect(status).not.toBe(0);
    // 原因がログに残る
    expect(stderr).toContain(message);
    expect(checked).toBeNull();
    expect(output).toBe("");
  });
});

/** 名前の付いた仕事の、次の仕事までの中身 */
function job(yaml: string, name: string): string {
  const jobs = yaml.slice(yaml.indexOf("\njobs:\n"));
  const found = jobs.split(/^(?= {2}[\w-]+:$)/m).find((part) => part.startsWith(`  ${name}:\n`));
  if (!found) throw new Error(`仕事「${name}」がありません`);
  return found;
}

const count = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].length;

// 取り違えると、入れた人に更新を届けられない版ができるか、本物の鍵が練習で使われる
describe("ビルドして署名する手順", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "build-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** 作り物の bun で手順を走らせ、`tauri build` が受け取った鍵と公開鍵を返す */
  function build(env: { PUBLISH: string; key?: string; password?: string }, pubkey = "app.pub") {
    writeFileSync(
      join(dir, "bun"),
      `#!/bin/bash
echo "$3 $4" >> "$DIR/calls"
if [ "$3 $4" = "signer generate" ]; then
  while [ "$1" != -w ]; do shift; done
  echo throwaway.key > "$2"; echo throwaway.pub > "$2.pub"
elif [ "$3" = build ]; then
  jq -n --argjson config "\${@: -1}" '{ key: env.TAURI_SIGNING_PRIVATE_KEY, password: env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD, pubkey: $config.plugins.updater.pubkey }' > "$DIR/built"
fi
`,
    );
    chmodSync(join(dir, "bun"), 0o755);
    writeFileSync(join(dir, "tauri.conf.json"), JSON.stringify({ plugins: { updater: { pubkey } } }));
    const { status, stdout } = spawnSync(
      "bash",
      ["-eo", "pipefail", "-c", stepScript(workflow("release-tauri.yml"), "Build and sign")],
      {
        encoding: "utf8",
        env: {
          PATH: `${dir}:${process.env.PATH}`,
          DIR: dir,
          RUNNER_TEMP: dir,
          GITHUB_OUTPUT: join(dir, "output"),
          CONFIG: join(dir, "tauri.conf.json"),
          TARGET: "target",
          BUNDLES: "app",
          PUBLISH: env.PUBLISH,
          TAURI_SIGNING_PRIVATE_KEY: env.key ?? "",
          TAURI_SIGNING_PRIVATE_KEY_PASSWORD: env.password ?? "",
        },
      },
    );
    const read = (name: string) =>
      existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "";
    return {
      status,
      stdout,
      generated: read("calls").includes("signer generate"),
      built: read("built") ? JSON.parse(read("built")) : null,
      output: read("output"),
    };
  }

  it.each([
    ["鍵がないとき", {}],
    ["本物の鍵が渡ってしまったとき", { key: "real.key", password: "real" }],
  ])("練習では、その場で作った鍵を使う：%s", (_, secrets) => {
    const { status, built, output } = build({ PUBLISH: "false", ...secrets });
    expect(status).toBe(0);
    expect(built).toEqual({ key: "throwaway.key", password: "rehearsal", pubkey: "throwaway.pub" });
    expect(output).toBe("pubkey=throwaway.pub\n");
  });

  it("本番では、渡された鍵とアプリの公開鍵を使い、鍵を作らない", () => {
    const { status, generated, built, output } = build({
      PUBLISH: "true",
      key: "real.key",
      password: "real",
    });
    expect(status).toBe(0);
    expect(generated).toBe(false);
    expect(built).toEqual({ key: "real.key", password: "real", pubkey: "app.pub" });
    // 後の手順に渡るのは公開鍵だけ
    expect(output).toBe("pubkey=app.pub\n");
  });

  it.each([
    ["秘密鍵", { password: "real" }, "app.pub"],
    ["パスワード", { key: "real.key" }, "app.pub"],
    ["公開鍵", { key: "real.key", password: "real" }, ""],
  ])("本番で%sがなければ、ビルドせずに止まる", (_, secrets, pubkey) => {
    const { status, stdout, generated, built } = build({ PUBLISH: "true", ...secrets }, pubkey);
    expect(status).not.toBe(0);
    expect(stdout).toContain("::error::");
    expect(generated).toBe(false);
    expect(built).toBeNull();
  });
});

// 練習では、鍵も権限も使わないので、崩れても気づけない。ここで見張る
describe("崩してはいけない作り", () => {
  const yaml = workflow("release-tauri.yml");
  const names = ["check", "build", "collect", "draft"];

  it("仕事は、ここで見張っている4つだけ", () => {
    const jobs = yaml.slice(yaml.indexOf("\njobs:\n") + "\njobs:\n".length);
    expect([...jobs.matchAll(/^ {2}([\w-]+):$/gm)].map((match) => match[1])).toEqual(names);
  });

  it("秘密鍵は「Build and sign」の手順にだけ渡す", () => {
    const steps = job(yaml, "build").split(/^(?= {6}- )/m);
    const build = steps.find((step) => step.startsWith("      - name: Build and sign\n")) ?? "";
    expect(count(build, /\$\{\{ secrets\.TAURI_SIGNING_PRIVATE_KEY(_PASSWORD)? \}\}/g)).toBe(2);
    expect(count(yaml, /\bsecrets\b(?!:)/g)).toBe(2);
    // 環境変数として、後の手順に残さない
    expect(yaml).not.toContain("GITHUB_ENV");
  });

  it("書き込みの権限は draft だけが持つ", () => {
    expect(yaml).toMatch(/^permissions:\n {2}contents: read\n\n/m);
    expect(count(yaml, /^ *permissions:/gm)).toBe(2);
    expect(count(yaml, /\bwrite(-all)?$/gm)).toBe(1);
    expect(job(yaml, "draft")).toMatch(/^ {4}permissions:\n {6}contents: write\n {4}\w/m);
  });

  it("draft は練習では動かず、リポジトリのコードも動かさない", () => {
    const draft = job(yaml, "draft");
    expect(draft).toMatch(/^ {4}if: inputs\.publish$/m);
    const uses = [...draft.matchAll(/uses: ([^@\s]+)/g)].map((match) => match[1]);
    expect(uses).toEqual(["actions/download-artifact"]);
  });

  it("公開する手順がない", () => {
    expect(yaml).toMatch(/gh release create "\$tag" --draft /);
    expect(count(yaml, /gh release /g)).toBe(1);
    expect(yaml).not.toMatch(/draft=false|make_latest/);
  });

  it("練習では release の環境に入らない", () => {
    const environment = "    environment: ${{ inputs.publish && 'release' || '' }}\n";
    expect(job(yaml, "build")).toContain(environment);
    expect(count(yaml, /^ *environment:/gm)).toBe(1);
  });

  // 呼ぶ側にも scripts/release があることがある（display-control がそうだった）
  it("スクリプトは、呼ぶ側ではなく、このワークフローと同じコミットのものを使う", () => {
    const using = names.filter((name) => job(yaml, name).includes("release.ts"));
    expect(using).toEqual(["check", "build", "collect"]);
    for (const name of using) {
      const text = job(yaml, name);
      expect(text).toContain("      - id: scripts\n        uses: $/scripts/release\n");
      const steps = text.split(/^(?= {6}- )/m).filter((step) => step.includes("release.ts"));
      for (const step of steps) {
        expect(step).toContain("          SCRIPTS: ${{ steps.scripts.outputs.path }}\n");
        expect(count(step, /release\.ts/g)).toBe(count(step, /bun "\$SCRIPTS\/release\.ts" /g));
      }
    }
  });
});

it("見本の練習は、下書きを置かず、鍵も受け取らない", () => {
  const yaml = workflow("release-rehearsal.yml");
  expect([...yaml.matchAll(/^ *publish: (.+)$/gm)].map((match) => match[1])).toEqual(["false"]);
  expect(yaml).not.toMatch(/\bsecrets\b/);
});

// 式は呼ぶ側に書くので、アプリが写す README の見本を確かめる
describe("README の見本：下書きを出すか、練習だけにするか", () => {
  const readme = readFileSync(resolve(import.meta.dirname, "../../README.md"), "utf8");
  const sample = readme.match(/```yaml\n(name: Release\n[\s\S]+?)```/)?.[1] ?? "";
  const expression = sample.match(/^ {6}publish: \$\{\{(.+)\}\}$/m)?.[1];
  const publishes = (event_name: string, ref_type: string) =>
    new Function("github", `return ${expression}`)({ event_name, ref_type });

  it("手で動かせる", () => {
    expect(sample).toMatch(/^ {2}workflow_dispatch:$/m);
  });

  it("書き込みの権限を渡し、鍵は名前で渡す", () => {
    expect(sample).toMatch(/^ {4}permissions:\n {6}contents: write$/m);
    expect(sample).toContain("TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}");
    expect(sample).not.toContain("inherit");
  });

  it.each([
    ["push", "tag", true],
    ["push", "branch", false],
    ["workflow_dispatch", "branch", false],
    ["workflow_dispatch", "tag", false],
  ])("%s（%s）で下書きを出す：%s", (event, ref, expected) => {
    expect(publishes(event, ref)).toBe(expected);
  });
});
