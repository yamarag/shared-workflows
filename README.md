# shared-workflows

自作アプリ共通のCI/CD（再利用できるGitHub Actionsワークフロー）。各アプリはここのワークフローを、正確なバージョンを指定して呼び出す。

- 設計書：[docs/superpowers/specs/2026-11-30-shared-workflows-design.md](docs/superpowers/specs/2026-11-30-shared-workflows-design.md)
- リリースの設計書：[docs/superpowers/specs/2026-12-24-release-tauri-design.md](docs/superpowers/specs/2026-12-24-release-tauri-design.md)
- AIの自動レビュー（ここにはワークフローを置かない）：[docs/superpowers/specs/2026-12-02-auto-review-design.md](docs/superpowers/specs/2026-12-02-auto-review-design.md)

## ワークフロー

技術ごとに分かれている。アプリは使うものだけを呼ぶ。リリースのほかは、入力値をすべて省略できる。

| ファイル | 中身 | 入力値（既定値） |
| --- | --- | --- |
| `web.yml` | `bun run lint`、`bun run typecheck`、`bun run test --run`、`bun run build` | `working-directory`（`.`） |
| `rust.yml` | Linux では Tauri 用のシステムパッケージを入れ、画面側をビルドしてから `cargo fmt --check`、`cargo clippy -- -D warnings`、`cargo test` | `working-directory`（`.`）、`tauri-directory`（`src-tauri`）、`runs-on`（`ubuntu-latest`。`v1.1.0` から） |
| `worker.yml` | Cloudflare Workers の `typecheck` と `test --run` | `working-directory`（`.`）、`worker-directory`（`relay`） |
| `supabase.yml` | 手元用の Supabase（db・auth・REST・gateway）を起動し、`supabase test db` と `bun run test:integration` | `working-directory`（`.`） |
| `secrets.yml` | gitleaks でリポジトリの全履歴を調べる（`--redact`） | `working-directory`（`.`。mise.toml を読む場所。調べる対象は常にリポジトリ全体） |
| `release-tauri.yml` | PC アプリ（Tauri）をビルドして署名し、GitHub Releases に下書きを置く。練習だけもできる | 下の「PC アプリをリリースする」（`v1.2.0` から） |

- `working-directory` は、リポジトリのルートからの場所。`tauri-directory` と `worker-directory` は `working-directory` からの場所
- リリースのほかは、どれも `permissions: contents: read` だけで動き、秘密情報は受け取らない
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
    uses: yamarag/shared-workflows/.github/workflows/web.yml@v1.1.0
  rust:
    uses: yamarag/shared-workflows/.github/workflows/rust.yml@v1.1.0
  worker:        # Workers を使うアプリだけ
    uses: yamarag/shared-workflows/.github/workflows/worker.yml@v1.1.0
  supabase:      # Supabase を使うアプリだけ
    uses: yamarag/shared-workflows/.github/workflows/supabase.yml@v1.1.0
  secrets:
    uses: yamarag/shared-workflows/.github/workflows/secrets.yml@v1.1.0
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

### PC アプリをリリースする（`v1.2.0` から）

`v1.2.3` の形のタグをプッシュすると、ビルドして署名し、GitHub Releases に**下書き**を置く。公開は持ち主が行う。タグのとき以外は練習になり、使い捨ての鍵でビルドと署名の確かめまで行って、何も置かない。

```yaml
name: Release

# A version tag makes a draft release. A change to this file only rehearses: it builds with a
# throwaway key and drafts nothing. So does a run started by hand, which is for other changes,
# such as tauri.conf.json and Cargo.toml.
on:
  push:
    tags: ["v*"]
    branches: ["**"]
    # Not looked at for tags.
    paths:
      - .github/workflows/release.yml
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  # A rehearsal by hand must not take the place of a release that waits.
  group: release-${{ github.event_name }}-${{ github.ref }}
  cancel-in-progress: ${{ github.ref_type == 'branch' }}

jobs:
  release:
    # Only the job that drafts the release uses this, but the run does not start without it.
    permissions:
      contents: write
    uses: yamarag/shared-workflows/.github/workflows/release-tauri.yml@v1.2.0
    with:
      name: my-app
      publish: ${{ github.event_name == 'push' && github.ref_type == 'tag' }}
      builds: |
        [
          {
            "os": "macos-latest",
            "target": "universal-apple-darwin",
            "rust-targets": "x86_64-apple-darwin aarch64-apple-darwin",
            "bundles": "app",
            "file": "macos/*.app.tar.gz",
            "suffix": "universal.app.tar.gz",
            "platforms": "darwin-x86_64,darwin-aarch64"
          },
          {
            "os": "windows-latest",
            "target": "x86_64-pc-windows-msvc",
            "rust-targets": "x86_64-pc-windows-msvc",
            "bundles": "nsis",
            "file": "nsis/*-setup.exe",
            "suffix": "x64-setup.exe",
            "platforms": "windows-x86_64"
          }
        ]
    # They exist only in the `release` environment, which the build job enters. Naming them here
    # is what lets that job see them.
    secrets:
      TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}
      TAURI_SIGNING_PRIVATE_KEY_PASSWORD: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY_PASSWORD }}
```

**入力値**

| 入力値 | 中身 |
| --- | --- |
| `name`（必須） | 配るファイルの名前の始まり。英字にする（GitHub は、ほかの文字を変えてしまう） |
| `builds`（必須） | ビルドの一覧（JSON）。中身は下の表 |
| `publish`（必須） | `true` なら下書きを置く。`false` なら練習だけ。見本の式をそのまま使う |
| `working-directory` | `mise.toml` と `package.json` のあるフォルダ（既定 `.`） |
| `tauri-directory` | `Cargo.toml` のあるフォルダ。`working-directory` からの場所（既定 `src-tauri`） |

| `builds` の項目 | 中身 |
| --- | --- |
| `os` | ランナーのラベル |
| `target` | `tauri build` に渡すターゲット |
| `rust-targets` | 入れておく Rust のターゲット（空白で区切る） |
| `bundles` | `tauri build` に渡す、作るものの種類 |
| `file` | 配るファイル。`target/<target>/release/bundle` からの場所で、ちょうど1つに当てはまるように書く |
| `suffix` | 配る名前の終わり。`<name>_<版>_<suffix>` になる |
| `platforms` | `latest.json` に書く OS（カンマで区切る） |

**置かれるもの**：`builds` の1件ごとに、ファイルとその署名（`.sig`）。それに、アプリの更新機能が読む `latest.json`。

**最初に準備すること**

- 更新用の署名の鍵を、アプリごとに作る（`bun run tauri signer generate`）。パスワードは必ず付ける（空だと、ワークフローが止まる）。鍵をなくすと、入れてあるアプリに更新を届けられなくなる
- `release` の環境を作り、`v*` のタグでだけ使えるようにする。秘密鍵とパスワードは、この環境の Secrets（`TAURI_SIGNING_PRIVATE_KEY` と `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`）にだけ置く
- `v*` のタグの付け直しと削除を、タグのルールセットで禁止する

**アプリの設定**

- 版の番号は `Cargo.toml` の `[package]` にだけ、`数字.数字.数字` の形で書く。`tauri.conf.json` には書かない。Cargo のワークスペースから引き継ぐ形（`version.workspace = true`）は読めない。`target` フォルダも `tauri-directory` の中に置く
- [更新の部品](https://v2.tauri.app/plugin/updater/)（`tauri-plugin-updater`）を入れ、アプリに登録する。`Cargo.toml` には `serde_json` も要る
- `package.json` に `"tauri": "tauri"` のスクリプトを持つ。`@tauri-apps/cli` は 2.12 以上（署名に版の番号が入るのがこの版からで、入っていないと止まる）
- `tauri.conf.json`
  - `build.beforeBuildCommand` に `bun run build` を書く。ワークフローは画面側を別にビルドしない
  - `bundle.active` を `true` にする
  - `plugins.updater` を下のように書く。`pubkey` は、公開鍵のファイル（`.pub`）の場所ではなく中身。`createUpdaterArtifacts` はワークフローが付けるので書かない
  - Mac 版を出すなら、`bundle.macOS.signingIdentity` を `"-"`（簡易の署名）にする。**書かなくてもワークフローは止まらず、アプリ本体が署名されないまま配られる。** ダウンロードした Mac で開けないおそれがある

```json
"plugins": {
  "updater": {
    "endpoints": ["https://github.com/<持ち主>/<アプリ>/releases/latest/download/latest.json"],
    "requireSignedVersion": true,
    "pubkey": "<公開鍵のファイルの中身>"
  }
}
```

**更新の部品の登録と `endpoints` は、ワークフローでは確かめられない。** 間違えたまま配ると、入れた人に更新を届けられず、手で入れ直してもらうことになる。最初の版を出したら、次の版への更新を一度試す。

**知っておくこと**

- 次のときは、ビルドの前に止まる：タグと `Cargo.toml` の番号が違う、タグのコミットが既定のブランチに入っていない、公開済みの最新の版より新しくない
- 練習では分からないことが3つある。どれも、だめなら本番のタグのときに、下書きを作る前に止まる
  - Secrets が正しく置かれているか（練習は `release` の環境に入らない）
  - `pubkey` が書かれていて、秘密鍵と合っているか（練習では使い捨ての公開鍵に差し替える）
  - 番号が `数字.数字.数字` の形で、公開済みの版より新しいか
- 下書きは、ふつうのリリースとして公開する。プレリリースにすると、`latest.json` が `latest` の場所に出ず、更新が届かない
- 同じタグでもう一度流すと、前の下書きは消して作り直す。公開済みなら、何も変えずに止まる
- 付けたタグは直さない。間違えたら次の番号を出す

## 呼ぶ側の約束

リリースだけの約束は、上の「PC アプリをリリースする」に書いた。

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

`.github/workflows/ci.yml` が、そのコミットにあるリリース以外の5つのワークフローを、見本アプリ（`example/`）に向けて呼ぶ。タグを付ける前の版をそのまま試せる。`rust.yml` は、Linux・Mac・Windows の3つで呼ぶ。`release-tauri.yml` が使うスクリプト（`scripts/`）のテストも、ここで毎回流す。

`release-tauri.yml` は時間がかかるので、`.github/workflows/release-rehearsal.yml` が、リリースの部品（ワークフローと `scripts/release/`）か見本アプリの Tauri 側を変えたときだけ、Mac と Windows で練習を流す。ほかの変更で確かめたいときは手で動かす。

```bash
gh workflow run release-rehearsal.yml --ref <ブランチ>
```

見本は同じリポジトリの中の呼び出しなので、別のリポジトリから呼んだときの動き（スクリプトの取り方と Secrets）は確かめられない。`release-tauri.yml` を大きく変えたら、タグを付ける前に、アプリから `@<コミットの SHA>` で呼んで練習する。

このリポジトリに、シンボリックリンクは足さない。リンク切れがあると、`uses: $/...` が失敗する（[actions/runner#4631](https://github.com/actions/runner/issues/4631)）。

見本アプリの Supabase は、他のアプリの手元の Supabase と同時に動かせるよう、ポートを `5532x` にずらしてある。`supabase.yml` は、この範囲も予約する。
