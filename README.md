# shared-workflows

自作アプリ共通のCI/CD（再利用できるGitHub Actionsワークフロー）。各アプリはここのワークフローを、正確なバージョンを指定して呼び出す。

- 設計書：[docs/superpowers/specs/2026-11-30-shared-workflows-design.md](docs/superpowers/specs/2026-11-30-shared-workflows-design.md)
- AIの自動レビュー（ここにはワークフローを置かない）：[docs/superpowers/specs/2026-12-02-auto-review-design.md](docs/superpowers/specs/2026-12-02-auto-review-design.md)

## ワークフロー

技術ごとに分かれている。アプリは使うものだけを呼ぶ。入力値はすべて省略できる。

| ファイル | 中身 | 入力値（既定値） |
| --- | --- | --- |
| `web.yml` | `bun run lint`、`bun run typecheck`、`bun run test --run`、`bun run build` | `working-directory`（`.`） |
| `rust.yml` | Linux では Tauri 用のシステムパッケージを入れ、画面側をビルドしてから `cargo fmt --check`、`cargo clippy -- -D warnings`、`cargo test` | `working-directory`（`.`）、`tauri-directory`（`src-tauri`）、`runs-on`（`ubuntu-latest`。`v1.1.0` から） |
| `worker.yml` | Cloudflare Workers の `typecheck` と `test --run` | `working-directory`（`.`）、`worker-directory`（`relay`） |
| `supabase.yml` | 手元用の Supabase（db・auth・REST・gateway）を起動し、`supabase test db` と `bun run test:integration` | `working-directory`（`.`） |
| `secrets.yml` | gitleaks でリポジトリの全履歴を調べる（`--redact`） | `working-directory`（`.`。mise.toml を読む場所。調べる対象は常にリポジトリ全体） |

- `working-directory` は、リポジトリのルートからの場所。`tauri-directory` と `worker-directory` は `working-directory` からの場所
- どのワークフローも `permissions: contents: read` だけで動き、秘密情報は受け取らない
- `runs-on` は、ジョブを動かすランナーのラベル（`ubuntu-latest`・`macos-latest`・`windows-latest` など）。OS ごとに違うコードがあるアプリは、下の「OS ごとに Rust を確かめる」のように並べて呼ぶ。公開リポジトリなら、Mac と Windows の標準のランナーも無料

## 呼び方

```yaml
name: CI

on:
  push:
    branches: ["**"]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  # On main every commit gets its own group, so no run is canceled or replaced.
  # On other branches a newer push cancels the older run.
  group: ci-${{ github.ref == 'refs/heads/main' && github.sha || github.ref }}
  cancel-in-progress: true

jobs:
  web:
    uses: yamarag/shared-workflows/.github/workflows/web.yml@v1.0.1
  rust:
    uses: yamarag/shared-workflows/.github/workflows/rust.yml@v1.0.1
  worker:        # Workers を使うアプリだけ
    uses: yamarag/shared-workflows/.github/workflows/worker.yml@v1.0.1
  supabase:      # Supabase を使うアプリだけ
    uses: yamarag/shared-workflows/.github/workflows/supabase.yml@v1.0.1
  secrets:
    uses: yamarag/shared-workflows/.github/workflows/secrets.yml@v1.0.1
```

- CI はすべてのブランチへのプッシュで動かし、`pull_request` では動かさない（プルリクエストは自分のブランチからしか出ないので、プッシュの結果がそのままプルリクエストに表示される）
- 同じブランチに新しいプッシュが来たら前の回を止める。main はコミットごとに別のグループにして、止めも置き換えもしない
- `@v1.0.0` のような正確なバージョンで呼ぶ。`@main` や `@v1` では呼ばない

### OS ごとに Rust を確かめる（`v1.1.0` から）

OS ごとに別のコードを書くアプリ（`#[cfg(target_os = "...")]` など）は、`rust` を3つの OS に並べて呼ぶ。1つの OS で失敗しても、ほかの OS の結果を見られるように `fail-fast: false` にする。

```yaml
jobs:
  rust:
    name: rust (${{ matrix.os }})
    strategy:
      fail-fast: false
      matrix:
        os: [ubuntu-latest, macos-latest, windows-latest]
    uses: yamarag/shared-workflows/.github/workflows/rust.yml@v1.1.0
    with:
      runs-on: ${{ matrix.os }}
```

- どの OS でも、手順は bash で動く（Windows も PowerShell ではなく Git Bash）
- Tauri 用のシステムパッケージ（`apt-get`）を入れるのは Linux のときだけ。Mac と Windows は、ランナーに入っているもので足りる
- Mac と Windows でも `mise install` を走らせるので、`mise.toml` のツールはすべて、その OS で入るものにする
- Windows では、Tauri のビルドが `src-tauri/icons/icon.ico`（`tauri.conf.json` の `bundle.icon` に `.ico` があれば、そのファイル）を必要とする。`bundle.active` が `false` でも要る

## 呼ぶ側の約束

- `working-directory` に `mise.toml` と `bun.lock` を置く。node・bun・rust・supabase・gitleaks のバージョンはここから入る（`mise install` で入れるので `mise.lock` は必須ではないが、置けば手元と同じものが入る）。rust は `components = "rustfmt,clippy"` を付ける（`rust.yml` が `cargo fmt` と `cargo clippy` を使うため）
- `package.json` に `lint`・`typecheck`・`test`（vitest）・`build` のスクリプトがある
- Supabase を使うアプリは `test:integration` のスクリプトがある。接続先は `supabase status` から読む（リポジトリにキーを置かない）
- Supabase のポートは、既定の 54320〜54329 のままにする。`supabase.yml` は、この範囲を最初に予約して、外への通信に割り当てられないようにする（割り当てられると `supabase start` が失敗する）。変えたアプリも動くが、予約の対象から外れる
- Workers のフォルダ（Bun のワークスペース）に `typecheck`・`test` のスクリプトがある
- Tauri の `frontendDist` は、`bun run build` が作るフォルダを指す
- gitleaks の誤検知を許すときは、該当行の `gitleaks:allow` か `.gitleaks.toml` の allowlist を使う。`.gitleaksignore`（コミットごとの指紋）は使わない。`secrets.yml` はマージコミットの差分も調べるので、手元でマージすると同じ行がマージコミットの指紋で再び見つかり、main の CI が失敗するため

## バージョン

- 番号の上げ方
  - 互換性を壊す変更（入力値の削除や意味の変更、呼ぶ側の約束の追加）：大きい番号（`v2.0.0`）
  - ワークフローや入力値の追加：中くらいの番号（`v1.1.0`）
  - それ以外（アクションの更新、不具合の修正）：小さい番号（`v1.0.1`）
- `v*` のタグは付け直しも削除もできない（タグのルールセット）。間違えたタグは直さず、次の番号を出す
- Dependabot が、ワークフローの中で SHA で固定したアクションの更新を月1回プルリクエストにする。マージしたら小さい番号を上げる

## このリポジトリの CI

`.github/workflows/ci.yml` が、そのコミットにある5つのワークフローを、見本アプリ（`example/`）に向けて呼ぶ。タグを付ける前の版をそのまま試せる。`rust.yml` は、Linux・Mac・Windows の3つで呼ぶ。

見本アプリの Supabase は、他のアプリの手元の Supabase と同時に動かせるよう、ポートを `5532x` にずらしてある。`supabase.yml` は、この範囲も予約する。
