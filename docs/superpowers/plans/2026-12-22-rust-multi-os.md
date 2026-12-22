# rust.yml を Mac と Windows でも動かす 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `rust.yml` に入力値 `runs-on` を足し、見本アプリの Rust のチェックが `ubuntu-latest`・`macos-latest`・`windows-latest` のすべてで通るようにして、`v1.1.0` を出す。

**Architecture:** `rust.yml` のジョブの `runs-on` を入力値にし、シェルをジョブ全体で bash にそろえ、Linux 専用の `apt-get` を Linux のときだけにする。このリポジトリの `ci.yml` は `rust` ジョブを `strategy.matrix` で3つの OS に並べて呼ぶ。テストにあたるものは、このリポジトリの CI（見本アプリ `example/` に向けた実行）。

**Tech Stack:** GitHub Actions（再利用ワークフロー、matrix）、mise、Bun、Tauri v2（Rust）

**Spec:** `docs/superpowers/specs/2026-12-22-rust-multi-os-design.md`（1回目の設計書 `docs/superpowers/specs/2026-11-30-shared-workflows-design.md` も直す）

## Global Constraints

- 入力値 `runs-on` は `type: string`、`default: ubuntu-latest`。省いた呼び出しは今と同じ動きにする
- 他人が作ったアクションの SHA と `MISE_VERSION: 2025.12.13` は変えない
- `actions/checkout` の `persist-credentials: false`、`permissions: contents: read` は今のまま
- コミットは公開用アドレス `4836069+yamarag@users.noreply.github.com`（`git config user.email` で確かめる）
- CI の設定を変えたコミットは、すぐプッシュして CI の結果を見る（`gh run watch`）。失敗したらログから原因を調べて直し、通るまで続ける
- プルリクエストは、すべてのタスクが終わって CI が通ってから作る

## Review Focus

1. **入力値を省いた呼び出し（今のアプリ）の動きが変わらないこと**：既定の `ubuntu-latest` で、`apt-get` の手順が今までどおり動く → Task 1 で、Ubuntu のジョブのログに「Install Tauri system dependencies」が走っていることを確かめる
2. **Windows で bash の書き方（`"$MANIFEST"`、`\` の行継ぎ）が PowerShell に渡らないこと** → Task 1 で、Windows のジョブの `cargo fmt` の手順のログで、シェルが bash であることを確かめる
3. **Windows・Mac で、見本アプリの `mise.toml` の全ツール（supabase・gitleaks を含む）が `mise install` で入ること**：入らないと、Rust と関係ないところで失敗する → Task 1 の CI で確かめる。失敗したら、既定の Linux の動きを変えない形で直す
4. **キャッシュのない初回の Windows の実行が `timeout-minutes` に収まること** → Task 1 で、各 OS のジョブにかかった時間を記録し、30分の8割（24分）を超えていたら `timeout-minutes` を広げる
5. **Rust のキャッシュが OS ごとに分かれること**（同じキャッシュを別の OS で使わない）→ Task 1 で、2回目の実行のログで各 OS の rust-cache のキーに OS 名が入り、キャッシュが当たっていることを確かめる

---

## ファイルの構成

```
.github/workflows/rust.yml      入力値 runs-on、bash、Linux だけの apt-get（Task 1）
.github/workflows/ci.yml        rust を3つの OS の matrix で呼ぶ（Task 1）
README.md                       入力値の表と呼び方の例（Task 2）
docs/superpowers/specs/2026-11-30-shared-workflows-design.md   費用の決まり・rust.yml の行（Task 2）
```

### Task 1: rust.yml を3つの OS で動かす

**Files:**
- Modify: `.github/workflows/rust.yml`
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Produces: `rust.yml` の入力値 `runs-on`（string、既定 `ubuntu-latest`、説明 `Runner label for the job, such as ubuntu-latest, macos-latest or windows-latest`）。README（Task 2）がこの名前と既定値を使う

赤い状態を先に見る手順は置かない。入力値がないうちに `ci.yml` から `runs-on` を渡すと、ワークフローの読み込みで失敗するだけで、Mac・Windows で何が壊れるかは見えないため。

- [ ] **Step 1: `rust.yml` を直す**
  - `on.workflow_call.inputs` に `runs-on` を足す（上の Interfaces のとおり）
  - ジョブの `runs-on: ${{ inputs.runs-on }}`
  - `defaults.run` に `shell: bash` を足す（`working-directory` と並べる）
  - 「Install Tauri system dependencies」の手順に `if: runner.os == 'Linux'`
- [ ] **Step 2: `ci.yml` を直す**
  - `rust` ジョブに `strategy: { fail-fast: false, matrix: { os: [ubuntu-latest, macos-latest, windows-latest] } }` を足し、`with` に `runs-on: ${{ matrix.os }}` を渡す
  - `name: rust (${{ matrix.os }})` を付け、ジョブの表示で OS がわかるようにする
- [ ] **Step 3: コミットしてプッシュし、CI を見る**

```bash
git add .github/workflows/rust.yml .github/workflows/ci.yml
git commit -m "ci: let rust.yml run on macOS and Windows"
git push -u origin claude/rust-multi-os
gh run watch --exit-status "$(gh run list --branch claude/rust-multi-os --limit 1 --json databaseId --jq '.[0].databaseId')"
```

  Expected：全ジョブ成功。rust は `rust (ubuntu-latest)`・`rust (macos-latest)`・`rust (windows-latest)` の3つ
- [ ] **Step 4: Review Focus の 1・2・4 をログで確かめる**
  - Ubuntu で「Install Tauri system dependencies」が走り、Mac・Windows では skipped
  - Windows の `cargo fmt` の手順のシェルが bash（ログの `shell: C:\Program Files\Git\bin\bash.EXE ...`）
  - 各 OS のジョブ時間（`gh run view <id> --json jobs --jq '.jobs[] | [.name, .startedAt, .completedAt]'`）。24分を超えた OS があれば `timeout-minutes` を広げ、コミットして Step 3 からやり直す
- [ ] **Step 5: キャッシュが当たるか確かめる（Review Focus 5）**

```bash
gh workflow run ci.yml --ref claude/rust-multi-os
```

  2回目の実行で、各 OS の rust-cache の手順に `Cache restored` 系の表示があり、キーに OS 名が入っていること

### Task 2: README と設計書を直す

**Files:**
- Modify: `README.md`
- Modify: `docs/superpowers/specs/2026-11-30-shared-workflows-design.md`

**Interfaces:**
- Consumes: Task 1 の入力値 `runs-on`（既定 `ubuntu-latest`）

- [ ] **Step 1: README を直す**
  - ワークフローの表の `rust.yml` の行：中身を「Linux では Tauri のシステムパッケージを入れ、…」に直し、入力値に `runs-on`（`ubuntu-latest`）を足す
  - 表の下に一行：`runs-on` はランナーのラベル。OS ごとに違うコードがあるアプリは、下の例のように `strategy.matrix` で並べて呼ぶ。公開リポジトリなら Mac・Windows の標準ランナーも無料
  - 呼び方の例の `rust` を、matrix で3つの OS に並べる形にする（`fail-fast: false`、`name: rust (${{ matrix.os }})`）。ふつうの Linux だけのアプリは、`runs-on` を省けばよいことをコメントで書く
  - 呼び方の例のバージョンは `@v1.0.1` のままにする（`v1.1.0` はまだない。タグを付けた後に別のコミットで直す）。ただし `runs-on` を使う rust の行には「`v1.1.0` から」と書く
  - 「このリポジトリの CI」の節に、rust は3つの OS で動かすことを足す
- [ ] **Step 2: 1回目の設計書を直す**
  - 失敗の条件の「MacやWindowsの実行で時間を使いすぎ、無料の範囲を超える心配が出る」を、「大きいランナー（larger runners）など、公開リポジトリでも有料になる実行を使う」に直す
  - 制約の表の「費用」を「無料（公開リポジトリで標準のランナーを使う。Mac・Windows も無料。いつ流すかは呼ぶ側が決める）」に直す
  - 「1回目で決めたこと」の `rust.yml` の行に、`runs-on`（既定 `ubuntu-latest`。2026-12-22 に追加、`v1.1.0`。[設計](2026-12-22-rust-multi-os-design.md)）を足す
- [ ] **Step 3: コミットしてプッシュし、CI が通ることを確かめる**

```bash
git add README.md docs/superpowers/specs/2026-11-30-shared-workflows-design.md
git commit -m "docs: describe the runs-on input of rust.yml"
git push
```

### Task 3: プルリクエストとリリース

- [ ] **Step 1:** プルリクエストを作る（タイトル例：`ci: rust.yml を Mac と Windows でも動かせるようにする`。本文に `Closes #10`、変わったこと、各 OS のジョブ時間、マージ後に `v1.1.0` を出すこと）
- [ ] **Step 2:** Codex の自動レビューを待ち、指摘に1件ずつ返信する。`gh pr view <番号> --json mergeable` でコンフリクトがないことを確かめる
- [ ] **Step 3:** 持ち主のマージ依頼を待つ（自分ではマージしない）
- [ ] **Step 4:** マージ依頼を受けたら、手元で `git merge --no-ff` してプッシュし、マージコミットに注釈付きタグ `v1.1.0` を付けてプッシュ。GitHub Releases にリリースノート（入力値 `runs-on` の追加。省けば今と同じ。3つの OS に並べる呼び方）を作る。続けて README の呼び方の例を `@v1.1.0` に直すプルリクエストを出す
