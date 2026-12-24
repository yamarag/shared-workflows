# CI/CD共通リポジトリ 設計書

2026-11-30 作成、2026-12-02 更新（1回目の細部を決めた）、2026-12-24 更新（2回目をPCアプリのリリースだけにした）

> この文書が設計の正本。変更はこのファイルを直してコミットする（Claude Docs にあった最初の版は参照用に残っているだけ）。

自作アプリのテスト・ビルド・リリース・公開の処理を、GitHubの再利用できるワークフロー（`workflow_call`）として1か所にまとめるリポジトリ。各アプリはここを呼び出すだけにする。

## 目的

自作アプリ（最初はゲーム管理アプリ `game-collection`、後にランチャーやディスプレイ制御アプリなど）は、どれも同じ技術（Tauri、Vite＋React、Bun、mise、必要に応じてSupabaseとCloudflare Workers）で作る。CI/CDの処理もほぼ同じになるので、アプリごとに書き写すのではなく1か所で管理し、直すときはここだけ直せばよいようにする。

## ゴール・やらないこと・失敗の条件

**ゴール**

- 各アプリのリポジトリには「どの処理を、どのバージョンで、どの入力値で呼ぶか」だけを書けばよい
- ここを直したとき、各アプリは自分の都合のよいときにバージョンを上げて取り込める
- 公開リポジトリのまま、秘密情報が漏れない形で動く
- 無料で動く

**やらないこと**

- アプリ固有の処理（そのアプリにしかないテストや手順）。それは各アプリのリポジトリに書く
- GitHub Actions以外のCIへの対応
- 新しいアプリのファイル一式の用意（それはアプリ雛形 `app-template` の役目）
- AIの自動レビュー（ワークフローではなく、ChatGPTのCodexの設定で行う。[自動レビューの設計書](2026-12-02-auto-review-design.md)）

**失敗の条件**（動いていても、こうなったら失敗）

- ログや成果物に秘密情報やアプリのデータが出る
- ここの変更で、各アプリのCIが知らないうちに壊れる
- 外部の人のプルリクエストで、秘密情報を使う処理が動く
- 大きいランナー（larger runners）など、公開リポジトリでも有料になる実行を使う

## 制約

| 項目 | 内容 |
| --- | --- |
| 公開範囲 | このリポジトリも、呼び出す各アプリのリポジトリも、GitHubの公開リポジトリ（再利用ワークフローの実行時間は呼び出し側に数えられるので、呼び出し側も公開であることが無料の前提。秘密情報の検出も無料で使える） |
| 費用 | 無料。公開リポジトリで標準のランナーを使う分は、MacとWindowsも無料で上限もない（2026-12-22に見直し。[rust.yml を Mac と Windows でも動かす設計](2026-12-22-rust-multi-os-design.md)）。いつ流すかは呼ぶ側が決める |
| ツールのバージョン | 呼び出し元のリポジトリの `mise.toml` から入れる（miseの公式アクション `jdx/mise-action`）。手元とCIで同じバージョンにする |
| パッケージ管理 | Bun。テストは `bun run test`（`bun test` は別のテストランナーが動くので使わない） |
| 他人が作ったアクション | コミットの固有番号（SHA）で固定する |
| コミット | 公開用アドレス（noreply）で行う。GitHubのWeb画面での操作（ファイル編集、プルリクエストのマージボタン）はしない。Web画面での操作はアカウント本来のアドレスで記録されるため。プルリクエストのマージは「マージ依頼」で行う：持ち主がマージしてよいかを判断してセッションに依頼し、Claudeが手元で main にマージ（`git merge --no-ff`）してプッシュする。プルリクエストが「マージ済み」になったのを確かめたら、リモートの作業ブランチを消す（`git push origin --delete <ブランチ>`）。「Automatically delete head branches」はオンだが、手元でマージした場合に効くかは確かめられていないため |

## 検討した作り方

| 分かれ道 | 検討した案 | 選んだ案 | 理由 |
| --- | --- | --- | --- |
| 共通処理の置き方 | 各アプリに書き写す / 共通リポジトリの再利用できるワークフロー / 複合アクション（composite action） | 共通リポジトリの再利用できるワークフロー | 持ち主が選んだ構成（アプリごとにリポジトリを分け、CI/CDだけ共通リポジトリにまとめる）。ジョブ単位でまとめられ、実行環境の指定や権限もまとめて管理できる。細かい手順の共通化に複合アクションを併用するのは構わない |
| バージョンの付け方 | mainを直接呼ぶ / 動くタグ（`v1`） / 正確なバージョンのタグ（`v1.2.0`） | 正確なバージョンのタグ | mainや動くタグでは、ここの変更で各アプリが知らないうちに壊れる |
| ワークフローの分け方（1回目で決定） | A. 1本に全部入れ、使わない処理を入力値で切る / B. 上の表の「処理」ごとに3本 / C. 技術ごとに5本に分け、アプリは使うものだけ呼ぶ | C | これからのアプリが同じ構成とは限らない。Aでは違いが増えるたびに「使う・使わない」の入力値が1本に混ざっていく。Cなら使わないものは呼ばないだけで、新しい種類のチェックは既存のファイルに触らず足せる。呼ぶ側でバージョンを書く場所が増えるのは、同じ番号への機械的な置き換えで済む |
| 問題のあるパッケージの検出（1回目で決定） | ① GitHubの脆弱性の通知（Dependabot alerts） / ② CIで `bun audit`・`cargo audit` | ① | ②はコードを変えていなくても、新しい脆弱性が公表された日からCIが失敗し、手元の作業と関係のないところで止まる。CIが失敗するのは自分の変更が原因のときだけにする |
| 依存の自動更新（1回目で決定） | 入れない / GitHub Actionsだけ / npm・cargoも | GitHub Actionsだけ（月1回） | SHAで固定したアクションを手で調べ直さずに済む。npm・cargoまで入れるとプルリクエストが頻繁に来て、「ツールは意図して上げる」方針とも合わない。Dependabotのプルリクエストは自分のものではないので、Codexの自動レビューは走らない |

## 提供する処理

| 処理 | 中身 | 主な実行タイミング | 作る回 |
| --- | --- | --- | --- |
| チェック | 書き方、型、単体テスト（画面側とRust側、Workers） | プッシュ | 1回目（`web.yml`・`rust.yml`・`worker.yml`） |
| データベースのテスト | 手元用のSupabaseを起動し、アクセス制御やデータの変更をテスト | 同上 | 1回目（`supabase.yml`） |
| 秘密情報と依存パッケージの点検 | 秘密情報の混入（gitleaks）。問題のあるパッケージの検出はワークフローではなく、GitHubの脆弱性の通知で行う（下の「1回目で決めたこと」） | 同上 | 1回目（`secrets.yml`） |
| E2E（Web） | PlaywrightでChrome系とSafari系 | 同上 | 3回目 |
| E2E（PCアプリ） | WebdriverIOとTauri用のサービス（`@wdio/tauri-service`）。アプリに組み込むWebDriverの仕組み（`tauri-plugin-wdio-webdriver`）を使うので、Macも有料のサービスなしで動く。毎回はLinux、MacとWindowsはリリース時 | 同上／リリース | 3回目 |
| PCアプリのリリース | TauriでMac向け（IntelとAppleシリコンの両方入りの1本）とWindows向け（ユーザーごとに入れるインストーラー。管理者の許可が要らない）を作り、更新ファイルに署名してGitHub Releasesに下書きとして置く。最新版の情報ファイルも置く。持ち主が確かめて公開する | バージョンのタグ | 2回目（`release-tauri.yml`） |
| Webの公開 | Vercelへ。mainは本番、プルリクエストは確認用 | main、プルリクエスト | 3回目 |
| 中継役の公開 | Cloudflare Workersへ | main | 3回目 |
| データベースの変更の反映 | Supabaseの確認用へ適用したあと、GitHubの環境の保護ルールで持ち主が承認してから本番へ適用 | main | 3回目 |

**作る順番**

1. ゲーム管理アプリのP0で、ワークフローをそのリポジトリの中に再利用できる形で書く
2. 1回目：そのうち「チェック」「データベースのテスト」「秘密情報と依存パッケージの点検」をここへ移し、`v1.0.0` を付ける。ゲーム管理アプリはここを呼ぶ形に切り替える
3. 2回目：display-control で動いた「PCアプリのリリース」をここへ移し、`v1.2.0` を付ける（2026-12-24に決定。下の「2回目で決めたこと」）
4. 3回目：E2Eと、Web・中継役・データベースの公開を、ゲーム管理アプリのP8で動いてから移す

## 呼び出し方とバージョンの管理

- 各アプリは `uses: yamarag/shared-workflows/.github/workflows/<処理>.yml@<バージョン>` の形で呼ぶ
- 各アプリは `v1.2.0` のような正確なバージョンで呼ぶ（動くタグ `v1` では呼ばない）。更新は各アプリ側で番号を上げて取り込むので、ここの変更で各アプリが知らないうちに壊れることはない
- 互換性を壊す変更（入力値の削除や意味の変更）は大きい番号を上げる（`v2.0.0`）
- アプリごとの違い（アプリ名、フォルダ、使う機能の有無など）は入力値で渡す
- 秘密情報は必要なものだけを個別に渡す（`secrets: inherit` は使わない）
- このリポジトリ自身にも、各処理が動くかを確かめるための小さな見本アプリとそのテストを置く

## 安全対策

- 外部の人のプルリクエストでは、秘密情報を使う処理（公開やリリース）を動かさない。そもそも、このリポジトリと各アプリのリポジトリでは、プルリクエストを出せる人を共同作業者（持ち主だけ）に絞っている（`pull_request_creation_policy=collaborators_only`）
- 正確なバージョンのタグが動かないことが前提なので、`v*` のタグは付け直しも削除もできないようにする（タグのルールセット）。間違えたタグは直さず、次の番号を出す
- 処理ごとに必要最小限の権限（`permissions`）だけを与える
- ログや成果物は他人に見える前提で扱う。秘密情報やアプリのデータをログに出したり成果物に入れたりしない

## Claude の判断（違えば直す）

- 各アプリは正確なバージョンで呼ぶ
- Mac向けは両方入りの1本、Windows向けはユーザーごとに入れるインストーラー（ランチャーが管理者の許可なしに入れ替えられるように）
- PCアプリのリリースは下書きにして持ち主が公開する。データベースの本番反映は持ち主の承認を挟む
- PCアプリのE2Eは、アプリに組み込むWebDriverの仕組みを使う。この仕組みはテスト用のビルドにだけ入れる
- 見本アプリの範囲（各ワークフローを最小の中身で試す。rust は最小の Tauri アプリにする）
- 呼ぶ側のCIをブランチへのプッシュだけで動かし、`pull_request` では動かさない
- 共通の手順を複合アクションにまとめない（リリースのスクリプトの置き場所を返すものだけは例外。「2回目で決めたこと」）
- 各ジョブに時間の上限を付ける

## 1回目で決めたこと（2026-12-02）

game-collection の `.github/workflows/checks.yml`（web・relay・rust・database・secrets の5ジョブ。すでに `workflow_call` の形）を、ここへ移す。中身の手順は game-collection で動いているものをそのまま使い、アプリごとに違うところだけを入力値にする。

**ワークフロー**（すべて `on: workflow_call`、`permissions: contents: read`）

| ファイル | 中身（`bun install --frozen-lockfile` と mise によるツールの導入の後） | 入力値（すべて省略できる） |
| --- | --- | --- |
| `web.yml` | `bun run lint`、`bun run typecheck`、`bun run test --run`、`bun run build` | `working-directory`（既定 `.`） |
| `rust.yml` | Tauri の Linux 用のシステムパッケージを入れる、Rust のキャッシュ、`bun run build`（Tauri が画面側のビルド結果を必要とするため）、`cargo fmt --check`、`cargo clippy -- -D warnings`、`cargo test` | `working-directory`（既定 `.`）、`tauri-directory`（既定 `src-tauri`。`working-directory` からの場所）、`runs-on`（既定 `ubuntu-latest`。2026-12-22に追加、`v1.1.0`。Linux 用のシステムパッケージはLinuxのときだけ入れる） |
| `worker.yml` | Cloudflare Workers の `typecheck` と `test --run`（`bun run --cwd <フォルダ>`） | `working-directory`（既定 `.`）、`worker-directory`（既定 `relay`。`working-directory` からの場所） |
| `supabase.yml` | 最初に Supabase のポート（既定の 54320〜54329 と、見本アプリの 55320〜55329）を予約し、外への通信に割り当てられないようにする。手元用の Supabase を起動（db・auth・REST・gateway だけ。game-collection と同じ除外リスト。標準出力には手元のキーと DB の URL が入るので、ログに残さない）、`supabase test db`、`bun run test:integration`、起動の失敗時にポートを使っているもの、失敗時に `docker ps -a`、最後に必ず `supabase stop --no-backup` | `working-directory`（既定 `.`） |
| `secrets.yml` | gitleaks で、リポジトリの全履歴を調べる（`--redact`。履歴全体を取るため `fetch-depth: 0`。衝突の解決で入った秘密情報も見つけるため、マージコミットの差分も調べる） | `working-directory`（既定 `.`。mise.toml を読む場所。調べる対象は常にリポジトリ全体） |

- 入力値の `working-directory` は、`defaults.run.working-directory` と mise-action の `working_directory` に渡す。shared-workflows 自身が見本アプリ（`example/`）を試すために要る。各アプリは普段は省略する
- 呼ぶ側が守る約束：`mise.toml` と `bun.lock` を `working-directory` に置く。`package.json` に `lint`・`typecheck`・`test`（vitest）・`build` のスクリプトを持つ。Supabase を使うアプリは `test:integration` を持つ。Supabase のポートは既定のままにする（変えると予約の対象から外れる）。Workers のフォルダは `typecheck`・`test` を持つ。約束から外れるアプリが出てきたら、そのとき入力値を足す（中くらいの番号を上げる）
- ツールのバージョンは呼ぶ側の `mise.toml` から入れる。mise 自体のバージョンと、他人が作ったアクションの SHA は各ワークフローの中で固定する
- 各ジョブに時間の上限（`timeout-minutes`）を付け、止まらない実行で時間を使い切らないようにする
- 共通の手順を、このリポジトリの複合アクション（`.github/actions/`）にまとめることはしない。再利用ワークフローの中からは、このリポジトリのアクションを `yamarag/shared-workflows/...@<バージョン>` の形でしか呼べず、ワークフローとアクションでバージョンがずれるため（2026-07-30 に出た `$/` の記法ならずれない。2回目のリリースではこれを使う）。チェックアウトと mise の導入の数行は各ファイルに書く

**呼ぶ側（各アプリ）の `ci.yml`**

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
    uses: yamarag/shared-workflows/.github/workflows/web.yml@v1.0.0
  rust:
    uses: yamarag/shared-workflows/.github/workflows/rust.yml@v1.0.0
  worker:        # Workers を使うアプリだけ
    uses: yamarag/shared-workflows/.github/workflows/worker.yml@v1.0.0
  supabase:      # Supabase を使うアプリだけ
    uses: yamarag/shared-workflows/.github/workflows/supabase.yml@v1.0.0
  secrets:
    uses: yamarag/shared-workflows/.github/workflows/secrets.yml@v1.0.0
```

- CIは「すべてのブランチへのプッシュ」で動かし、`pull_request` では動かさない。プルリクエストは自分のブランチからしか出ないので、プッシュの結果がそのままプルリクエストに表示される。2回走らず、途中のCIの確認もブランチのプッシュだけで済む（自動レビューの設計書の「途中でプルリクエストを作らない」と合う）。タグのプッシュでは動かさない
- 同じブランチに新しいプッシュが来たら前の回を止める。main は止めない。main はコミットごとに別のグループにする（同じグループだと、実行中の回は止まらなくても、待っている回が次のプッシュに置き換えられて消えるため）
- 変えたファイルで流すものを絞ることはしない。文書に秘密情報が紛れ込むこともあるので gitleaks は毎回走らせたいのと、今のCIは1.5分ほどで終わるため。キャッシュは今のまま（Rust の `Swatinem/rust-cache`）。mise-action のキャッシュは、`install: false` にしているため実際には保存されない（game-collection の checks.yml から引き継いだ状態。1ジョブ10〜15秒ほどなので、直すのは後の版）
- この形は app-template にも入れる

**見本アプリ**（`example/`）

5つのワークフローがそれぞれ実際に動くことを、最小の中身で確かめる。ツールのバージョンは game-collection の `mise.toml` に合わせる。

- web：TypeScript の小さな関数1つとそのテスト。lint・型・テスト・ビルドが通る（React は入れない）
- rust：画面のない最小の Tauri アプリ（`src-tauri`）。素の Rust にしないのは、Ubuntu の更新で Tauri 用のシステムパッケージが入らなくなる、といった壊れ方をここで先に見つけるため
- worker：最小の Workers 1つ（`example/worker`、Bun のワークスペース）と、Cloudflare のテスト環境（`@cloudflare/vitest-plugin`）で動くテスト
- supabase：行レベルセキュリティ付きの表1つ、DB のテスト（pgTAP）1本、`supabase status` から接続先を読むつなぎこみのテスト1本
- secrets：リポジトリ全体に gitleaks をかける

このリポジトリ自身の `.github/workflows/ci.yml` は、上の呼ぶ側の形で、`./.github/workflows/<処理>.yml` を `working-directory: example`（と `worker-directory: worker`）で呼ぶ。こうするとブランチにある、タグを付ける前のワークフローをそのまま試せる。

**バージョンとリリース**

- `v1.0.0` は、game-collection で試してから付ける（タグは付け直せないため、本物のアプリで通ったものに番号を付ける）
  1. shared-workflows の作業ブランチをプッシュし、見本アプリで CI が通ることを確かめる
  2. game-collection のセッションが、切り替えのブランチで各ワークフローを `@<shared-workflows のコミットのSHA>` で呼び、プッシュして CI が通ることを確かめる（プルリクエストはまだ作らない）
  3. shared-workflows のプルリクエストを作り、Codex の指摘に対応し、マージ依頼で main に入れて `v1.0.0` を付ける
  4. game-collection のセッションが、`@<SHA>` を `@v1.0.0` に置き換えてプルリクエストを作る
- 番号の上げ方：互換性を壊す変更（入力値の削除や意味の変更、呼ぶ側の約束の追加）は大きい番号、ワークフローや入力値の追加は中くらいの番号、それ以外（アクションの更新、不具合の修正）は小さい番号
- タグは、マージ依頼で main に入れた後、そのマージコミットに注釈付きタグ（`git tag -a`）を公開用アドレスで付けてプッシュする。あわせて GitHub Releases に、変わったことと呼ぶ側でやること（入力値の追加など）を書いたリリースノートを作る
- `v*` のタグは、タグのルールセットで付け直しと削除を禁止する。リリースを出すアプリのリポジトリにも入れる（2回目で決定。display-control には入っている）
- Dependabot alerts とタグのルールセットの設定は、持ち主の了解を得て、このセッションが `gh api` で行う（2026-12-02に了解済み）
- README に、各ワークフローの呼び方・入力値・呼ぶ側の約束を書く

**依存の点検と更新**

- 4つのアプリのリポジトリ（game-collection・shared-workflows・app-template・app-launcher）で、GitHubの脆弱性の通知（Dependabot alerts）をオンにする。CIには点検を入れない
- このリポジトリに `.github/dependabot.yml` を置き、GitHub Actions（`package-ecosystem: github-actions`）だけを月1回更新する。マージしたら小さい番号を上げる。アプリ側の同じ設定は app-template に入れる

## 2回目で決めたこと（2026-12-24）

display-control で動いている、PCアプリ（Tauri）のリリースだけを移す。1回目と同じく、実際のアプリで動いたものを移す。詳しい中身は[リリースの設計書](2026-12-24-release-tauri-design.md)。

- 分け方は1回目を引き継ぎ、処理ごとに1つのファイルにする。リリースは `release-tauri.yml`
- スクリプトは `scripts/release/` に置き、`uses: $/scripts/release` で、ワークフローと同じコミットのものを使う
- 安全の作りは変えない：秘密鍵を使うのはビルドの手順だけ、書き込みの権限は下書きを置く仕事だけ、公開は持ち主が行う、練習では使い捨ての鍵を使う
- 重いもの（MacとWindowsでのビルド）は、このリポジトリでは、リリースの部品か見本アプリの Tauri 側を変えたときと、手で動かしたときだけ流す。各アプリでは、タグのときと、呼ぶ側が決めた練習のときに流す
- display-control での練習が通ってからプルリクエストを作る。マージと `v1.2.0` のタグは、それぞれ持ち主の依頼を待つ

## 3回目に相談して決めること

- E2E（Web・PCアプリ）と、Web・中継役・データベースの公開を、どのファイルに分けるか
- E2Eのうち重いもの（MacとWindowsでの実行など）を、いつ流すか
