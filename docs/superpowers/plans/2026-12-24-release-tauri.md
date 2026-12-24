# PCアプリのリリース（release-tauri.yml） 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** display-control のリリースのワークフローとスクリプトをここへ移し、見本アプリの練習が Mac と Windows で通るようにする。

**Architecture:** `release-tauri.yml`（`workflow_call`）の3つの仕事が `uses: $/scripts/release` でスクリプトの置き場所を受け取り、呼ぶ側の bun で動かす。スクリプトとテストは `scripts/` の小さなパッケージに置き、`ci.yml` で毎回テストする。`release-rehearsal.yml` が見本アプリで練習を流す。

**Tech Stack:** GitHub Actions、Bun、TypeScript、Vitest、Tauri 2.13、mise

**Spec:** `docs/superpowers/specs/2026-12-24-release-tauri-design.md`

## 進め方

- 計画のあと、このセッションで続けて実装する（持ち主の指示）。Task 5 の終わりで**必ず止まる**
- 元のファイルは `git -C ~/work/personal/display-control show origin/main:<場所>` で読むだけにする。display-control のフォルダでは何も変えない

## Global Constraints

- 入力値・Secrets の名前と既定値、手順の動きは元のまま。変えるのはスクリプトの場所の取り方だけ
- 秘密鍵を使うのはビルドの手順だけ、`contents: write` は `draft` だけ、公開は持ち主が行う、練習では使い捨ての鍵を使う
- 他人のアクションの SHA と `MISE_VERSION: 2025.12.13` は、ここの5本と同じ（元とも同じ）
- スクリプトは Node の標準の機能だけを使う
- `node = "26.14.0"`、`bun = "1.4.5"`、`@tauri-apps/cli` は 2.12 以上
- シンボリックリンクを足さない
- コミットは公開用アドレス。ワークフローを変えたらすぐプッシュし、CI が通るまで直す。プルリクエストは作らない

## Review Focus

1. 呼ぶ側にも `scripts/release/` がある（display-control がそう）→ それでも、ここのスクリプトが動く（Task 2 のテスト）
2. `check` と `collect` は `bun install` をしない → 依存パッケージなしで動く（Task 1 のテスト）
3. Windows では置き場所が `D:\a\...` の形になる → そのまま渡って動く（Task 1 のテスト、Task 3 の Windows の練習）
4. タグを選んで手で動かす → 公開の準備をせず、練習になる（Task 4 のテスト）
5. 見本の練習が、設定の間違いで本番の動きをする → `publish: false` 以外を書けない（Task 3 のテスト）

---

### Task 1: スクリプトとテスト

**Files:**
- Create: `scripts/release/lib.ts`、`scripts/release/release.ts`（元から写す。`release.ts` の先頭の説明は場所に合わせて直す）
- Create: `scripts/release/action.yml`
- Create: `scripts/package.json`、`scripts/bun.lock`、`scripts/mise.toml`、`scripts/mise.lock`、`scripts/tsconfig.json`、`scripts/vitest.config.ts`
- Test: `scripts/tests/release.test.ts`（元から写し、場所だけ直す）、`scripts/tests/action.test.ts`
- Modify: `.github/workflows/ci.yml`、`.gitignore`（要れば）

**Interfaces — Produces:**
- `uses: $/scripts/release` の出力 `path`：`release.ts` のあるフォルダ
- コマンド `check`・`collect`・`update-info`（引数は元のまま）
- `bun run typecheck`、`bun run test`（`scripts/` で）

- [ ] **Step 1:** パッケージとテストを置く。`action.test.ts` は次の2つ
  - `置き場所をそのまま返す`：`action.yml` の `run` を bash で動かす。`GITHUB_ACTION_PATH` が `/home/runner/work/_actions/a b/scripts/release` と `D:\a\_actions\new\scripts\release` のとき、`GITHUB_OUTPUT` が `path=<同じ値>\n`
  - `依存パッケージを使わない`：`release.ts` と `lib.ts` の `from "..."` が、`node:` で始まるか `./lib` だけ
- [ ] **Step 2:** `mise exec -- bun run test --run` → スクリプトと `action.yml` がないので失敗
- [ ] **Step 3:** スクリプトを写し、`action.yml` を書く（複合アクション、手順は `path` を書き出す1つだけ、`shell: bash`）
- [ ] **Step 4:** `typecheck` と `test --run` が通る
- [ ] **Step 5:** `ci.yml` に `scripts` のジョブを足す（ubuntu、`contents: read`、checkout → mise → `bun install --frozen-lockfile` → `typecheck` → `test --run`。書き方は `web.yml` に合わせる）
- [ ] **Step 6:** コミット `feat: add the release scripts`

### Task 2: ワークフロー本体

**Files:**
- Create: `.github/workflows/release-tauri.yml`
- Test: `scripts/tests/release-workflow.test.ts`

**Interfaces — Consumes:** Task 1 の `path`。**Produces:** `workflow_call` の入力値 `name`・`builds`・`publish`・`working-directory`・`tauri-directory` と、2つの Secrets

- [ ] **Step 1:** テストを書く。元の「下書きを置く手順」を写し、次を足す（ジョブは `^  <名前>:$` で切り出す）
  - `秘密鍵は「Build and sign」の手順にだけ渡す`：`secrets.TAURI_SIGNING_` が出るのは2回で、どちらもこの手順の中
  - `書き込みの権限は draft だけ`：`: write` はファイル全体で1回、`draft` の中。ファイルの先頭の `permissions` は `contents: read` だけ
  - `draft は練習では動かず、リポジトリのコードも動かさない`：`if: inputs.publish` があり、`uses:` は `actions/download-artifact` だけ
  - `公開する手順がない`：`gh release create` に `--draft` が付き、`gh release edit`・`--draft=false`・`draft=false` がない
  - `練習では release の環境に入らない`：`environment: ${{ inputs.publish && 'release' || '' }}` が `build` にあり、ほかにない
  - `スクリプトは同じコミットのものを使う`：`release.ts` を使う仕事（`check`・`build`・`collect`）のどれにも `uses: $/scripts/release` があり、`$GITHUB_WORKSPACE/scripts` がどこにもない
- [ ] **Step 2:** 失敗を確かめる
- [ ] **Step 3:** 元を写し、3つの仕事に `- id: scripts` / `uses: $/scripts/release` を足す。`release.ts` を呼ぶ手順の `env` に `SCRIPTS: ${{ steps.scripts.outputs.path }}` を足し、`bun "$SCRIPTS/release.ts"` にする。先頭の「移すとき」の説明を今の形に直す
- [ ] **Step 4:** テストが通る。元との差（`diff`）が Step 3 のぶんだけであることを確かめる
- [ ] **Step 5:** コミット `feat: add the Tauri release workflow`

### Task 3: 見本アプリでの練習

**Files:**
- Create: `.github/workflows/release-rehearsal.yml`
- Modify: `example/package.json`、`example/bun.lock`（`@tauri-apps/cli`、`"tauri": "tauri"`）、`example/src-tauri/tauri.conf.json`
- Test: `scripts/tests/release-workflow.test.ts`

**Interfaces — Consumes:** Task 2 の入力値

- [ ] **Step 1:** テスト `見本の練習は、下書きを置かない`：`release-rehearsal.yml` の `publish:` は1つだけで `false`、`secrets:` がない → 失敗を確かめる
- [ ] **Step 2:** `tauri.conf.json`：`version` を消す、`build.beforeBuildCommand: "bun run build"`、`bundle.active: true`、`bundle.macOS.signingIdentity: "-"`
- [ ] **Step 3:** `release-rehearsal.yml`：`name: example`、`publish: false`、`working-directory: example`、`builds` は display-control の `release.yml` と同じ2件。仕事に `permissions: contents: write`。動く条件は `workflow_dispatch` と、ブランチへのプッシュで `release-rehearsal.yml`・`release-tauri.yml`・`scripts/release/**`・`example/src-tauri/**`・`example/package.json`・`example/bun.lock`・`example/mise.toml` が変わったとき。同じブランチの前の回は止める
- [ ] **Step 4:** 手元の Mac で、使い捨ての鍵を使い、`--bundles app` のビルドから `collect` まで通す（作ったものは scratchpad に置き、終わったら消す）
- [ ] **Step 5:** コミット `ci: rehearse a release with the sample app`、プッシュ。CI と練習が通るまで直す
- [ ] **Step 6:** 練習の結果を確かめる
  - `draft` は skipped。Releases に下書きが増えていない
  - 成果物 `draft` に、`example_0.1.0_universal.app.tar.gz`・`example_0.1.0_x64-setup.exe`・それぞれの `.sig`・`latest.json` の5つ。`latest.json` に3つの OS（`darwin-x86_64`・`darwin-aarch64`・`windows-x86_64`）
  - Mac 版は `lipo -archs` が `x86_64 arm64`、`codesign --verify --deep --strict` が通る
  - ログに鍵の中身が出ていない
  - `Set up job` で、`$/scripts/release` がこのコミットから取られている

### Task 4: README

**Files:**
- Modify: `README.md`
- Test: `scripts/tests/release-workflow.test.ts`

- [ ] **Step 1:** 元の「下書きを出すか、練習だけにするか」のテストを写し、式を README の見本（`publish: ${{ ... }}`）から読む。4つの組み合わせで、`push` と `tag` のときだけ `true`。もう1つ、見本のワークフローに `workflow_dispatch:` がある → 失敗を確かめる
- [ ] **Step 2:** README に足す
  - ワークフローの表に `release-tauri.yml`。「入力値はすべて省略できる」「秘密情報は受け取らない」は、リリース以外の話に直す
  - 「PC アプリをリリースする（`v1.2.0` から）」：`release.yml` の見本、入力値の表（`builds` の7つの項目も）、呼ぶ側の約束（設計書の一覧のとおり）、練習で確かめられること・られないこと
  - 「このリポジトリの CI」に、スクリプトのテストと練習
- [ ] **Step 3:** テストが通る。コミット `docs: explain how to release a Tauri app`、プッシュ、CI が通る

### Task 5: レビューして、止まる

- [ ] **Step 1:** ブランチ全体を、別の担当に一度レビューしてもらい、指摘を直す。直したらプッシュし、CI と練習を通し直す
- [ ] **Step 2:** 持ち主に渡す：試すコミットの SHA（練習が通ったもの）、display-control で変えること（`uses:` の1行、`paths` と消すファイル、消してはいけないもの、確かめ方）
- [ ] **Step 3:** **止まる。** プルリクエストは、display-control の練習が通ったと持ち主から聞いてから作る。マージと `v1.2.0` のタグは、それぞれ持ち主の依頼を待つ
