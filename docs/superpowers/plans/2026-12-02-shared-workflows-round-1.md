# shared-workflows 1回目 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** game-collection の5つのチェック（web・rust・relay・database・secrets）を、技術ごとの再利用ワークフロー5本としてこのリポジトリに移し、見本アプリで動くことを確かめ、game-collection でも通ってから `v1.0.0` を付ける。

**Architecture:** `.github/workflows/{web,rust,worker,supabase,secrets}.yml` をそれぞれ `on: workflow_call` で書く。手順は game-collection の `checks.yml` をそのまま使い、作業フォルダなどアプリごとに違うところだけを入力値にする。このリポジトリの `ci.yml` が `./.github/workflows/<処理>.yml` を `example/`（見本アプリ）に向けて呼び、タグを付ける前の版を試す。

**Tech Stack:** GitHub Actions（再利用ワークフロー）、mise（`jdx/mise-action`）、Bun、Vite、Vitest、ESLint、Tauri v2（Rust）、Cloudflare Workers（wrangler、`@cloudflare/vitest-plugin`）、Supabase CLI（pgTAP）、gitleaks

**Spec:** `docs/superpowers/specs/2026-11-30-shared-workflows-design.md`（特に「1回目で決めたこと」）

## Global Constraints

- 他人が作ったアクションはコミットの SHA で固定する。使うのは game-collection と同じもの：`actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1`、`jdx/mise-action@7e2b3c3d1450331892809a84e22e30e3f52c1e92 # v5.5.0`、`Swatinem/rust-cache@d1527c8f67ef9af357290475d4af4b0fab8f12e0 # v2.9.3`
- mise 自体のバージョンは各ワークフローの `env: MISE_VERSION: 2025.12.13` で固定する。mise-action には `experimental: true`、`install: false` を渡し、その後で `mise install` を走らせる（core:rust に lockfile の URL がなく `--locked` が失敗するため。game-collection と同じ理由のコメントを残す）
- `actions/checkout` には必ず `persist-credentials: false` を付ける
- 各ワークフローは `permissions: contents: read`。秘密情報は受け取らない（`secrets:` の宣言なし）
- テストは `bun run test`（`bun test` は使わない）。CI では `bun run test --run`
- コミットは公開用アドレス `4836069+yamarag@users.noreply.github.com`（毎回 `git config user.email` で確かめる）
- CI の設定を変えたコミットは、すぐプッシュして CI が通るかを確かめる（`gh run watch`）。プルリクエストは最後（Task 8）まで作らない
- ログや成果物に秘密情報やアプリのデータを出さない。gitleaks は `--redact`

## Review Focus

1. **チェックが失敗したら、呼ぶ側の CI も失敗すること**：入力値や作業フォルダの扱いを間違えると、何も検査せずに緑になりうる → Task 1 で、わざと型エラーを入れた使い捨てのブランチを押し、web が赤くなることを確かめる
2. **`working-directory` を省略したアプリ（ルートに置くアプリ）で動くこと**：見本アプリは `example/` で呼ぶので、既定値 `.` の経路は見本では試されない → Task 7 で game-collection に試してもらう
3. **gitleaks が、作業フォルダに関係なくリポジトリの全履歴を調べること** → Task 5 で、ログの「commits scanned」の数が `git rev-list --count HEAD` と同じであることを確かめる
4. **Rust のキャッシュが作業フォルダの下でも効くこと**：効かないと毎回数分かかる → Task 2 で、2回目の実行で rust-cache のキャッシュが当たったことをログで確かめる
5. **Supabase のテストが失敗しても、後片付けとコンテナの表示が走ること** → Task 4 で、`if: failure()` と `if: always()` が付いていることをレビューで確かめる（わざと失敗させる実行はしない）

---

## ファイルの構成

```
.github/
  dependabot.yml                 GitHub Actions だけ月1回（Task 6）
  workflows/
    ci.yml                       このリポジトリの CI。example/ に向けて5本を呼ぶ
    web.yml  rust.yml  worker.yml  supabase.yml  secrets.yml
example/                         見本アプリ（最小）
  mise.toml  mise.lock           game-collection と同じツール・バージョン
  package.json  bun.lock         Bun のワークスペース（worker）
  eslint.config.js  tsconfig.json  vite.config.ts  vitest.config.ts  index.html
  src/greet.ts  src/greet.test.ts  src/main.ts
  src-tauri/                     画面のない最小の Tauri アプリ
  worker/                        最小の Cloudflare Workers
  supabase/                      表1つ＋pgTAP のテスト
  tests/integration/             supabase status から接続先を読むテスト
  vitest.integration.config.ts
README.md                        呼び方・入力値・呼ぶ側の約束（Task 6）
```

各ワークフローの中のジョブ名は、ファイル名と同じ（`web.yml` なら `web`）。呼ぶ側の画面には「web / web」のように出る。

## 各ワークフローの共通の形

```yaml
name: <Web|Rust|Worker|Supabase|Secrets>

on:
  workflow_call:
    inputs:
      working-directory:
        description: Folder that holds mise.toml and package.json, relative to the repository root
        type: string
        default: "."
      # rust.yml だけ tauri-directory（既定 src-tauri）、worker.yml だけ worker-directory（既定 relay）

permissions:
  contents: read

env:
  MISE_VERSION: 2025.12.13

jobs:
  <web>:
    runs-on: ubuntu-latest
    timeout-minutes: <下の表>
    defaults:
      run:
        working-directory: ${{ inputs.working-directory }}
    steps:
      - checkout（persist-credentials: false）
      - mise-action（version: ${{ env.MISE_VERSION }}、experimental: true、install: false、working_directory: ${{ inputs.working-directory }}）
      - run: mise install
      - …処理ごとの手順（game-collection の checks.yml と同じ）
```

| ファイル | `timeout-minutes` | 処理ごとの手順 |
| --- | --- | --- |
| `web.yml` | 15 | `bun install --frozen-lockfile`、`bun run lint`、`bun run typecheck`、`bun run test --run`、`bun run build` |
| `rust.yml` | 30 | Tauri のシステムパッケージ（game-collection と同じ apt の一覧）、rust-cache（`workspaces: ${{ inputs.working-directory }}/${{ inputs.tauri-directory }}`）、`bun install --frozen-lockfile`、`bun run build`、`cargo fmt --manifest-path <tauri-directory>/Cargo.toml --check`、`cargo clippy … -- -D warnings`、`cargo test …` |
| `worker.yml` | 15 | `bun install --frozen-lockfile`、`bun run --cwd <worker-directory> typecheck`、`bun run --cwd <worker-directory> test --run` |
| `supabase.yml` | 20 | `bun install --frozen-lockfile`、Supabase 起動（`supabase start -x studio,imgproxy,edge-runtime,logflare,vector,supavisor,mailpit,realtime,storage-api,postgres-meta`）、`supabase test db`、`bun run test:integration`、`if: failure()` で `docker ps -a`、`if: always()` で `supabase stop --no-backup` |
| `secrets.yml` | 10 | checkout に `fetch-depth: 0`、`gitleaks git "$GITHUB_WORKSPACE" --redact --verbose --no-banner` |

入力値は `run:` の中に `${{ inputs.* }}` で直接埋め込まず、ステップの `env:` に移してから `"$TAURI_DIR"` のようにシェル変数で使う（式の埋め込みによるコマンドの差し込みを避ける、GitHub の推奨の書き方）。`with:` や `workspaces:` のような、シェルを通らない所は式のままでよい。

## このリポジトリの ci.yml（Task 1 で作り、Task 2〜5 でジョブを足す）

設計書の「呼ぶ側の ci.yml」と同じトリガー・権限・concurrency にし、ジョブは次の形にする。

```yaml
jobs:
  web:
    uses: ./.github/workflows/web.yml
    with:
      working-directory: example
  # worker には worker-directory: worker も渡す
```

---

### Task 0: リポジトリの設定（Dependabot alerts とタグのルールセット）

持ち主の了解は 2026-12-02 に得ている（設計書の「バージョンとリリース」）。

**Files:** なし（GitHub の設定だけ）

- [ ] **Step 1: 4つのリポジトリで Dependabot alerts をオンにする**

```bash
for r in game-collection shared-workflows app-template app-launcher; do gh api -X PUT repos/yamarag/$r/vulnerability-alerts; done
```

- [ ] **Step 2: オンになったことを確かめる**

Run: `for r in game-collection shared-workflows app-template app-launcher; do gh api -i repos/yamarag/$r/vulnerability-alerts | head -1; done`
Expected: 4行とも `HTTP/2.0 204 No Content`

- [ ] **Step 3: shared-workflows に `v*` のタグのルールセットを作る**

`gh api -X POST repos/yamarag/shared-workflows/rulesets --input <json>` で、次の中身を送る。抜け道（bypass）は作らない。

```json
{
  "name": "Protect version tags",
  "target": "tag",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["refs/tags/v*"], "exclude": [] } },
  "rules": [{ "type": "deletion" }, { "type": "update" }]
}
```

- [ ] **Step 4: ルールセットを読み直して確かめる**

Run: `gh api repos/yamarag/shared-workflows/rulesets --jq '.[] | {name, target, enforcement}'`
Expected: `{"name":"Protect version tags","target":"tag","enforcement":"active"}`

---

### Task 1: 見本アプリの画面側と `web.yml`、このリポジトリの CI

**Files:**
- Create: `example/mise.toml`、`example/mise.lock`（game-collection のものを写す。ツールとバージョンは node 26.14.0、bun 1.4.5、rust 1.100.1＋rustfmt,clippy、aqua:supabase/cli 3.5.0、aqua:gitleaks/gitleaks 8.30.1）
- Create: `example/package.json`（`"name": "shared-workflows-example"`、`private`、`type: module`、scripts：`lint: eslint .`、`typecheck: tsc --noEmit`、`test: vitest`、`build: tsc --noEmit && vite build`）、`example/bun.lock`
- Create: `example/eslint.config.js`（`@eslint/js` と `typescript-eslint` の recommended だけ。ignores に `dist`、`src-tauri/target`、`node_modules`）、`example/tsconfig.json`（strict、`include: ["src"]`）、`example/vite.config.ts`、`example/vitest.config.ts`（`include: ["src/**/*.test.ts"]`）、`example/index.html`、`example/src/main.ts`
- Create: `example/src/greet.ts`、`example/src/greet.test.ts`
- Create: `.github/workflows/web.yml`、`.github/workflows/ci.yml`
- Modify: `.gitignore`（なければ作る。`node_modules/`、`dist/`、`target/`、`.superpowers/`、`.claude/worktrees/`、`.claude/settings.local.json`）

dev の依存は game-collection と同じ大きいバージョンにそろえる（`typescript` 6、`vite` ^8、`vitest` ^5、`eslint` ^10、`@eslint/js` ^10、`typescript-eslint` ^8、`globals` ^17）。

**Interfaces:**
- Produces: `example/package.json` の scripts `lint`・`typecheck`・`test`・`build`（Task 2 の `bun run build` が `example/dist` を作る前提）。`web.yml` の入力値 `working-directory`

- [ ] **Step 1: 失敗するテストを書く**

```ts
// example/src/greet.test.ts
import { expect, test } from "vitest";
import { greet } from "./greet";

test("greet は名前を入れたあいさつを返す", () => {
  expect(greet("shared-workflows")).toBe("Hello, shared-workflows!");
});
```

- [ ] **Step 2: 失敗することを確かめる**

Run: `cd example && mise install && bun install && bun run test --run`
Expected: FAIL（`./greet` が見つからない）

- [ ] **Step 3: `greet(name: string): string` を `example/src/greet.ts` に書く。`main.ts` は `greet` を呼んで `document.body` に表示するだけ**

- [ ] **Step 4: 手元で4つとも通ることを確かめる**

Run: `cd example && bun run lint && bun run typecheck && bun run test --run && bun run build`
Expected: すべて成功し、`example/dist/index.html` ができる

- [ ] **Step 5: `web.yml` と `ci.yml`（web のジョブだけ）を書く**（上の「共通の形」と「このリポジトリの ci.yml」のとおり）

- [ ] **Step 6: コミットしてプッシュし、CI を確かめる**

```bash
git add .gitignore example .github/workflows/web.yml .github/workflows/ci.yml
git commit -m "ci: add the reusable web workflow and a sample app to exercise it"
git push -u origin HEAD
gh run watch "$(gh run list -b "$(git branch --show-current)" -L1 --json databaseId -q '.[0].databaseId')" --exit-status
```

Expected: `web / web` が成功

- [ ] **Step 7: チェックが失敗したら CI も失敗することを確かめる（Review Focus 1）**

`greet.ts` の戻り値の型を `number` にした使い捨てのコミットを作り、`git push origin HEAD:refs/heads/tmp/ci-red-check` で押す。その実行の `web / web` が `bun run typecheck` で失敗することを確かめたら、`git push origin --delete tmp/ci-red-check` でブランチを消し、手元は `git reset --hard HEAD~1` で使い捨てのコミットを捨てる。

Expected: 使い捨てのブランチの実行は failure。作業ブランチには何も残らない

---

### Task 2: 最小の Tauri アプリと `rust.yml`

**Files:**
- Create: `example/src-tauri/Cargo.toml`（`name = "shared-workflows-example"`、`edition = "2024"`、`[lib] name = "example_lib"`、`crate-type = ["staticlib", "cdylib", "rlib"]`、`tauri-build = "2.8.0"`、`tauri = "2.13.0"`）、`Cargo.lock`、`build.rs`、`src/main.rs`、`src/lib.rs`、`tauri.conf.json`（`frontendDist: "../dist"`、`identifier: "io.github.yamarag.shared-workflows-example"`、`bundle.icon: ["icons/icon.png"]`）、`capabilities/default.json`、`icons/icon.png`（小さな正方形の PNG を1枚。`bunx tauri icon` は使わない）
- Create: `.github/workflows/rust.yml`
- Modify: `.github/workflows/ci.yml`（rust のジョブを足す）

**Interfaces:**
- Consumes: Task 1 の `bun run build`（`example/dist`）
- Produces: `rust.yml` の入力値 `working-directory`、`tauri-directory`

- [ ] **Step 1: 失敗するテストを書く**

```rust
// example/src-tauri/src/lib.rs の末尾
#[cfg(test)]
mod tests {
    #[test]
    fn app_version_matches_package() {
        assert_eq!(super::app_version(), env!("CARGO_PKG_VERSION"));
    }
}
```

- [ ] **Step 2: 失敗することを確かめる**

Run: `cd example && bun run build && cargo test --manifest-path src-tauri/Cargo.toml`
Expected: FAIL（`app_version` がない）

- [ ] **Step 3: `#[tauri::command] fn app_version() -> String` と `pub fn run()`（game-collection の lib.rs と同じ形）を書く**

- [ ] **Step 4: 手元で通ることを確かめる**

Run: `cd example && cargo fmt --manifest-path src-tauri/Cargo.toml --check && cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings && cargo test --manifest-path src-tauri/Cargo.toml`
Expected: すべて成功

- [ ] **Step 5: `rust.yml` を書き、`ci.yml` に rust のジョブを足す**

- [ ] **Step 6: コミットしてプッシュし、CI を確かめる**

コミットメッセージ：`ci: add the reusable rust workflow with a minimal Tauri sample`
Expected: `rust / rust` が成功

- [ ] **Step 7: キャッシュが効くことを確かめる（Review Focus 4）**

Run: `gh run rerun <その実行のID>` のあと、`gh run view <ID> --log --job <rust のジョブID> | grep -i "cache restored"`
Expected: rust-cache がキャッシュを戻したことを示す行がある

---

### Task 3: 最小の Workers と `worker.yml`

**Files:**
- Create: `example/worker/package.json`（`name: "shared-workflows-example-worker"`、scripts：`typecheck: tsc --noEmit`、`test: vitest`。依存は game-collection の relay と同じ：`hono`、`@cloudflare/vitest-plugin`、`@cloudflare/workers-types`、`vitest`、`wrangler`）、`wrangler.toml`（`name = "shared-workflows-example-worker"`、`main = "src/index.ts"`、`compatibility_date = "2026-11-30"`）、`tsconfig.json`（game-collection の relay と同じ）、`vitest.config.ts`（同じ）、`src/index.ts`、`test/health.test.ts`
- Modify: `example/package.json`（`workspaces: ["worker"]`）、`example/bun.lock`、`example/eslint.config.js`（必要なら worker の型の設定）
- Create: `.github/workflows/worker.yml`
- Modify: `.github/workflows/ci.yml`（worker のジョブ、`worker-directory: worker`）

**Interfaces:**
- Produces: `worker.yml` の入力値 `working-directory`、`worker-directory`

- [ ] **Step 1: 失敗するテストを書く**

```ts
// example/worker/test/health.test.ts
import { SELF } from "cloudflare:test";

test("GET /health は ok を返す", async () => {
  const res = await SELF.fetch("https://example.com/health");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});
```

- [ ] **Step 2: 失敗することを確かめる**

Run: `cd example && bun install && bun run --cwd worker test --run`
Expected: FAIL（`src/index.ts` がない、または 404）

- [ ] **Step 3: Hono で `GET /health` が `{ ok: true }` を返す Worker を `example/worker/src/index.ts` に書く**

- [ ] **Step 4: 手元で通ることを確かめる**

Run: `cd example && bun run --cwd worker typecheck && bun run --cwd worker test --run && bun run lint`
Expected: すべて成功

- [ ] **Step 5: `worker.yml` を書き、`ci.yml` に worker のジョブを足す**

- [ ] **Step 6: コミットしてプッシュし、CI を確かめる**

コミットメッセージ：`ci: add the reusable worker workflow with a minimal Workers sample`
Expected: `worker / worker` が成功し、`web / web` と `rust / rust` も成功のまま

---

### Task 4: Supabase の見本と `supabase.yml`

**Files:**
- Create: `example/supabase/`（`cd example && supabase init` で作る。`project_id` は `shared-workflows-example`）
- Create: `example/supabase/migrations/20261202000000_notes.sql`（表 `public.notes`：`id uuid primary key default gen_random_uuid()`、`owner uuid not null default auth.uid() references auth.users`、`body text not null`。行レベルセキュリティを有効にし、`authenticated` が `owner = auth.uid()` の行だけを読み書きできるポリシー）
- Create: `example/supabase/tests/notes.test.sql`（pgTAP）
- Create: `example/tests/integration/notes.test.ts`、`example/vitest.integration.config.ts`（game-collection と同じ中身）
- Modify: `example/package.json`（script `test:integration: vitest run --config vitest.integration.config.ts`、依存 `@supabase/supabase-js` ^2）、`example/bun.lock`
- Create: `.github/workflows/supabase.yml`
- Modify: `.github/workflows/ci.yml`（supabase のジョブ）

**Interfaces:**
- Produces: `supabase.yml` の入力値 `working-directory`。呼ぶ側の約束 `test:integration`

- [ ] **Step 1: 失敗するテストを書く**

```sql
-- example/supabase/tests/notes.test.sql
begin;
select plan(2);
select has_table('public', 'notes', 'notes の表がある');
select is(
  (select relrowsecurity from pg_class where oid = 'public.notes'::regclass),
  true,
  'notes は行レベルセキュリティが有効'
);
select * from finish();
rollback;
```

```ts
// example/tests/integration/notes.test.ts
// supabase status -o env から API_URL と PUBLISHABLE_KEY を読む（game-collection の tests/integration/helpers.ts の readStatusEnv と同じ方法）
test("ログインしていない利用者には notes が見えない", async () => {
  const { data, error } = await anon.from("notes").select("*");
  expect(error).toBeNull();
  expect(data).toEqual([]);
});
```

- [ ] **Step 2: 失敗することを確かめる**

手元で他の Supabase（game-collection など）が動いているとポートがぶつかるので、先に `supabase status` で確かめ、動いていればそちらを止めてもらうよう持ち主に頼むか、この手順は CI だけで確かめる。

Run: `cd example && supabase start -x <supabase.yml と同じ除外リスト> && supabase test db`
Expected: FAIL（notes の表がない）

- [ ] **Step 3: マイグレーションを書く**

- [ ] **Step 4: 手元で通ることを確かめる**

Run: `cd example && supabase db reset && supabase test db && bun run test:integration; supabase stop --no-backup`
Expected: pgTAP 2件と、つなぎこみのテスト1件が成功

- [ ] **Step 5: `supabase.yml` を書き（`if: failure()` と `if: always()` を付ける。Review Focus 5）、`ci.yml` に supabase のジョブを足す**

- [ ] **Step 6: コミットしてプッシュし、CI を確かめる**

コミットメッセージ：`ci: add the reusable supabase workflow with a minimal database sample`
Expected: `supabase / supabase` が成功

---

### Task 5: `secrets.yml`

**Files:**
- Create: `.github/workflows/secrets.yml`
- Modify: `.github/workflows/ci.yml`（secrets のジョブ）

**Interfaces:**
- Produces: `secrets.yml` の入力値 `working-directory`（mise.toml を読む場所だけ）

- [ ] **Step 1: 手元で gitleaks が通ることを確かめる**

Run: `cd example && gitleaks git .. --redact --no-banner`
Expected: `no leaks found`

- [ ] **Step 2: `secrets.yml` を書き、`ci.yml` に secrets のジョブを足す**

- [ ] **Step 3: コミットしてプッシュし、CI を確かめる**

コミットメッセージ：`ci: add the reusable secrets workflow`
Expected: `secrets / secrets` が成功し、5つのジョブがすべて成功

- [ ] **Step 4: 全履歴を調べていることを確かめる（Review Focus 3）**

Run: `gh run view <ID> --log --job <secrets のジョブID> | grep -i "commits scanned"` と `git rev-list --count HEAD`
Expected: 2つの数が同じ

---

### Task 6: Dependabot の設定と README

**Files:**
- Create: `.github/dependabot.yml`（`package-ecosystem: github-actions`、`directory: /`、`schedule.interval: monthly`、`commit-message.prefix: ci`）
- Modify: `README.md`（「いまは設計書だけがある状態」を消し、次を書く：5つのワークフローの表（中身・入力値・既定値）、呼ぶ側の `ci.yml` の見本（設計書と同じもの）、呼ぶ側の約束、バージョンの上げ方、Dependabot の更新をマージしたら小さい番号を上げること）

- [ ] **Step 1: 書く**

- [ ] **Step 2: README の呼ぶ側の `ci.yml` の見本が、設計書のものと同じであることを確かめる**

Dependabot の設定は GitHub が main でしか読まないので、正しく読めたかは Task 9 で確かめる

- [ ] **Step 3: コミットしてプッシュし、CI を確かめる**

コミットメッセージ：`docs: describe how to call the shared workflows` と `ci: update pinned GitHub Actions monthly with Dependabot`（2つに分ける）
Expected: 5つのジョブがすべて成功

---

### Task 7: game-collection で試す（game-collection のセッションに頼む）

このリポジトリからは game-collection を触らない。持ち主を通して game-collection のセッションに頼み、結果を待つ。

- [ ] **Step 1: 試すコミットの SHA を決める**

Run: `git rev-parse HEAD`（プッシュ済みであることを `git status -sb` で確かめる）

- [ ] **Step 2: 持ち主に、game-collection のセッションへの依頼文を渡す**

依頼文に入れること：
- 切り替えのブランチを作り、`.github/workflows/ci.yml` を設計書の「呼ぶ側の ci.yml」の形にする（トリガーを `push: branches: ["**"]` と `workflow_dispatch` に、`pull_request` をやめる、concurrency は main 以外で前の回を止める）。ジョブは web・rust・worker・supabase・secrets を `yamarag/shared-workflows/.github/workflows/<処理>.yml@<SHA>` で呼ぶ（入力値はすべて省略。relay は既定値 `relay` で合う）
- `.github/workflows/checks.yml` を消す
- プッシュして CI の5つのジョブが通ることを確かめる。プルリクエストはまだ作らない
- 結果（実行の URL、通ったか、失敗したならどのジョブのどの手順か）を持ち主に返す
- CLAUDE.md や実装計画に `checks.yml` や `pull_request` での CI の記述があれば、合わせて直す

- [ ] **Step 3: 結果を待つ。失敗したら、このリポジトリ側で直してプッシュし、新しい SHA で Step 2 からやり直す**

---

### Task 8: 仕上げのレビューとプルリクエスト

- [ ] **Step 1: 手元の Codex のレビュー**

Run: `codex review --base main`（呼び方が違えば `codex --help` で確かめる）
指摘は1件ずつ判断する。直すものは直してコミット・プッシュし、CI を確かめる。直さないものは、指摘の要約と理由を控えておく

- [ ] **Step 2: Claude の最終レビュー（superpowers:requesting-code-review）。指摘を直してプッシュし、CI を確かめる**

- [ ] **Step 3: プルリクエストを作る（superpowers:finishing-a-development-branch で「プッシュしてプルリクエストを作る」）**

本文に入れること：入っているもの（5つのワークフロー、見本アプリ、Dependabot、README、設計書の更新）、game-collection で試した実行の URL、「Codexの指摘で直さなかったもの」、マージ後にやること（`v1.0.0` のタグとリリース、game-collection の `@<SHA>` を `@v1.0.0` に置き換えること）。このまとめ役リポジトリの中身や作業の記録は書かない

- [ ] **Step 4: Codex の自動レビューの指摘に対応する。持ち主のマージ依頼を待つ（自分ではマージしない）**

---

### Task 9: マージ、`v1.0.0`、リリース（持ち主のマージ依頼の後）

- [ ] **Step 1: マージする**

`git config user.email` が公開用アドレスであることを確かめ、main を最新にして `git merge --no-ff <ブランチ>`、`git push origin main`。プルリクエストが「マージ済み」になったことを `gh pr view --json state` で確かめ、`git push origin --delete <ブランチ>`

- [ ] **Step 2: main の CI が通ることを確かめる**

- [ ] **Step 3: タグを付ける**

```bash
git tag -a v1.0.0 -m "v1.0.0" <マージコミット>
git push origin v1.0.0
```

- [ ] **Step 4: リリースを作る**

`gh release create v1.0.0 --title v1.0.0 --notes-file <ファイル>`。ノートには、5つのワークフローと入力値、呼ぶ側の約束、呼ぶ側の `ci.yml` の見本を書く

- [ ] **Step 5: Dependabot の設定が main で読めたことを確かめる**

Run: `gh run list -R yamarag/shared-workflows -e dynamic -L 3`
Expected: main に入った後の「Dependabot Updates」の実行が success（まだ走っていなければ、次の月の実行で確かめると持ち主に伝える）

- [ ] **Step 6: 持ち主に、game-collection のセッションへの2つ目の依頼文を渡す**

`@<SHA>` を `@v1.0.0` に置き換えてプッシュし、CI が通ったらプルリクエストを作る（finishing-a-development-branch の「プッシュしてプルリクエストを作る」）。あわせて、まとめ役のセッションに、開発メモの「いまの状況と次にやること」と「リポジトリと設計書」の表を直すよう頼む
