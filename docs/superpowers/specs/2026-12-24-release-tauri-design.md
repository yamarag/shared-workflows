# PCアプリのリリース（release-tauri.yml）を移す（設計）

- 日付：2026-12-24
- 大きさ：中くらい（ワークフロー1本とスクリプトの追加。`v1.2.0`）
- 元：display-control の `release-tauri.yml` と `scripts/release/`。Mac と Windows の v0.2.0 まで、これで公開できている

## 目的

display-control で動いているリリースの処理を、どの Tauri アプリからも呼べるようにする。次のアプリは、呼ぶだけの短いファイルを書けば、同じ安全の作りでリリースできる。直すときはここだけを直す。

## やること・やらないこと

**やる**

- `release-tauri.yml`（`workflow_call`）と、そのスクリプト・テストをここに置く。動きは display-control のものから変えない
- 見本アプリ（`example/`）で、Mac と Windows の練習（使い捨ての鍵でのビルド、署名の確かめ、`latest.json` 作り）が通るようにする
- README に、呼び方・入力値・呼ぶ側の約束を書く

**やらない**

- E2E、Web・中継役・データベースの公開。game-collection の P8 で動いてから、別に移す
- display-control の変更。切り替えは display-control のセッションが行う
- Linux 向けのリリース、Apple・Windows の正式なコード署名、`.dmg`
- 1回目の5本のワークフローを直すこと

**失敗の条件**

- 下の「崩さない4つ」のどれかが崩れる
- ワークフローと違う版のスクリプトが動く
- 練習で、本物の鍵が使われるか、呼ぶ側のリポジトリに何かが書き込まれる

## 崩さない4つ

| 決まり | 作り |
| --- | --- |
| 秘密鍵を使うのはビルドの手順だけ | 鍵とパスワードは、`build` の仕事の「Build and sign」の手順の `env` にだけ書く。ジョブやワークフロー全体の `env` に置かない |
| 書き込みの権限は、下書きを置く仕事だけ | ワークフロー全体は `contents: read`。`contents: write` は `draft` だけに書く。`draft` は練習では動かず、checkout もスクリプトの実行もしない |
| 公開は持ち主が行う | 作るのは下書きまで。公開する手順はどこにも置かない。公開済みの同じタグがあれば、何も変えずに止まる |
| 練習では使い捨ての鍵を使う | `publish` が `false` なら `release` の環境に入らず、その場で鍵を作り、公開鍵もそれに差し替える |

この4つは、ワークフローのファイルを読むテストと、手順を作り物のコマンドで動かすテストで確かめる。後の変更でうっかり崩したときに、CI で気づくため。

## スクリプトの取り方

呼び出されたワークフローの `actions/checkout` は、呼ぶ側のリポジトリを取ってくる。スクリプトはワークフローと同じ版でなければならない。

| 案 | 良いところ | 弱いところ |
| --- | --- | --- |
| **A. `uses: $/scripts/release`（持ち主が選んだ）** | 実行中のワークフローと同じリポジトリの同じコミットに必ず決まり、版を書く場所がない。アプリのフォルダの外に置かれる | 2026-07-30 に出た新しい記法 |
| B. 2つ目の checkout（`repository: job.workflow_repository`、`ref: job.workflow_sha`） | 公式文書に同じ用途の例がある | 3つの仕事に手順が増える。`repository` を書き忘れると、呼ぶ側のリポジトリを取ってくる。アプリのフォルダの中に置かれる |
| 呼ぶ側が版を入力値で渡す／スクリプトを YAML に埋め込む | — | 前者は書き間違えると版がずれる。後者はテストできない。どちらも選ばない |

公式文書で確かめたこと（2026-12-24）：

- `$/` は、書いてあるファイルのリポジトリの、実行中のコミットを指す。別のリポジトリから呼ばれた再利用ワークフローの中でも、呼ばれた側のリポジトリを指す（[workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)）
- ランナーは 2.336.0 以上が要る（[お知らせ](https://github.blog/changelog/2026-07-30-reference-same-repository-actions-with-self-repository-syntax/)）。GitHub の標準のランナーを使うので足りる
- 知られている不具合：リポジトリに、リンク切れのシンボリックリンクがあると失敗する（[actions/runner#4631](https://github.com/actions/runner/issues/4631)）。このリポジトリにシンボリックリンクはない。足さない

作り：

- `scripts/release/action.yml` は、自分の置き場所（`GITHUB_ACTION_PATH`）を出力 `path` で返すだけの小さな複合アクション。各仕事はこれを1回呼び、`bun "<path>/release.ts" <コマンド>` の形でスクリプトを動かす。手順の中身は display-control のものとほぼ同じに保てる
- スクリプトは、呼ぶ側の `mise.toml` の bun で動く。Node の標準の機能だけを使い、依存パッケージを持たない（`bun install` をしない仕事でも動くように）
- 1回目に「共通の手順を複合アクションにまとめない」と決めたのは、版がずれるため。`$/` ではずれないので、ここに限って使う

## Secrets が渡るか

渡る。[公式文書](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows)の条件は次の2つで、どちらも満たす。

- 呼ばれる側の仕事に `environment` を書く（`build` に、`publish` のときだけ `release`）。呼ぶ側の仕事には書けない
- 呼ぶ側が Secrets を名前で渡す。環境にしかない Secrets も、名前で渡せる

環境は、呼ぶ側のリポジトリの `release` を使う。display-control は、この形で v0.2.0 を出している（ただし、同じリポジトリの中の呼び出し）。

**練習では確かめられない。** 練習は `release` の環境に入らないため。別のリポジトリからの呼び出しで渡ることは、切り替えた後の最初の本番のタグで確かめる。渡らなければ「Build and sign」が、鍵がないと言って止まり、下書きは作られない。

## 置くもの

```
.github/workflows/release-tauri.yml      本体（workflow_call）
.github/workflows/release-rehearsal.yml  見本アプリで練習する
.github/workflows/ci.yml                 スクリプトのテストのジョブを足す
scripts/                                 1つの小さなパッケージ（mise.toml、package.json、bun.lock、tsconfig.json、vitest.config.ts）
  release/                               action.yml、release.ts、lib.ts
  tests/                                 release.test.ts、release-workflow.test.ts
example/                                 tauri の CLI とスクリプト、bundle の設定を足す
```

- パッケージをリポジトリの一番上に置かないのは、mise が上のフォルダの `mise.toml` も読み、見本アプリに影響するため

## 入力値と Secrets

display-control と同じ。名前も既定値も変えない。

| 入力値 | 中身 |
| --- | --- |
| `name`（必須） | 配るファイルの名前の始まり。英字にする |
| `builds`（必須） | ビルドの一覧（JSON）。1件に `os`・`target`・`rust-targets`・`bundles`・`file`・`suffix`・`platforms` |
| `publish`（必須） | `true` なら下書きを置く。`false` なら練習だけ |
| `working-directory` | 既定 `.` |
| `tauri-directory` | 既定 `src-tauri`。`working-directory` からの場所 |

Secrets は `TAURI_SIGNING_PRIVATE_KEY` と `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。練習では空なので「必須」にはせず、本番で空ならビルドの手順が止める。

## 呼ぶ側の約束

- `release` の環境を作り、`v*` のタグでだけ使えるようにする。鍵とパスワードは、この環境の Secrets にだけ置く。鍵はアプリごとに作る
- `v*` のタグの付け直しと削除を、タグのルールセットで禁止する
- 呼ぶ仕事に `permissions: contents: write` を渡す。練習だけのときも要る（呼ばれる側の仕事が求める権限を渡していないと、実行が始まらない）。実際に使うのは `draft` だけ
- `publish` は、タグのプッシュのときだけ `true` にする。手で動かしたときは、タグを選んでも練習にする
- Secrets は名前で渡す（`secrets: inherit` は使わない）
- 版の番号は `Cargo.toml` の `[package]` だけに、`数字.数字.数字` の形で書く。`tauri.conf.json` には書かない
- `package.json` に `tauri` のスクリプトを持つ。`@tauri-apps/cli` は 2.12 以上（署名に版の番号が入るのがこの版から。入っていないと止まる）
- `tauri.conf.json` で `bundle.active` を `true` にし、`plugins.updater` に `pubkey`・`endpoints`・`requireSignedVersion: true` を書き、`tauri-plugin-updater` を登録する（登録と `endpoints` はワークフローでは確かめられない）。`createUpdaterArtifacts` はワークフローが付けるので書かない
- `tauri.conf.json` の `build.beforeBuildCommand` に、画面側のビルド（`bun run build`）を書く。ワークフローは画面側を別にビルドしない
- Mac 版を出すアプリは、正式な署名がなければ `bundle.macOS.signingIdentity` を `"-"`（簡易の署名）にする。書かないとアプリ本体が署名されず、しかもワークフローは気づかない（確かめるのは更新用の署名だけ）。署名のないアプリは、ダウンロードした Mac で開けないおそれがある

## 見本での練習

- `release-rehearsal.yml` が、`release-tauri.yml` を `working-directory: example`、`publish: false`、Mac（両方入りの1本）と Windows（NSIS）で呼ぶ
- 動かすのは、リリースのワークフロー・スクリプトか、見本アプリの Tauri 側（`src-tauri/`、`package.json`、`bun.lock`、`mise.toml`）を変えたブランチへのプッシュと、手で動かしたとき。display-control では8分ほどかかったので、毎回は流さない（ワークフローの中のアクションの更新は、ファイルが変わるので対象に入る）
- 見本アプリも、公開鍵と更新情報の場所のほかは、上の約束どおりに設定する
- 見本アプリに更新の部品（`tauri-plugin-updater`）は入れない。練習の鍵はその場で作るので、公開鍵も置かない
- 見本は同じリポジトリの中の呼び出しなので、別のリポジトリから呼ばれたときにスクリプトが見つかるかは、display-control の練習で確かめる。2026-12-24 に確かめた：display-control から `@<コミットの SHA>` で呼び、自分のスクリプトを消した状態で、Mac と Windows の練習が通った。スクリプトは、どの仕事でも呼んだコミットから取られていた

## スクリプトのテスト

- display-control の2つのテストを移し、`ci.yml` で毎回流す（型の確かめも）
- 「下書きを出すか、練習だけにするか」の式は呼ぶ側にあるので、README の見本の式を読んでテストする。アプリはこの見本を写すため
- 足すもの：「崩さない4つ」と、見本の練習が必ず `publish: false` であること

## 出し方

1. 作業ブランチで、見本の練習と CI を通す
2. **止まる。** 試すためのコミットの SHA と、呼ぶ側で変えることを持ち主に渡す
3. display-control のセッションが `@<SHA>` で呼び、練習を通す
4. 通ったら、プルリクエストを作る。マージは持ち主の依頼を待つ
5. `v1.2.0` のタグは、持ち主の依頼を待って付ける
6. display-control が `@v1.2.0` に置き換え、次の版のタグで本番を確かめる

`release-tauri.yml` は、このリポジトリで初めて秘密情報を受け取るワークフローになる。呼ぶ側から見て中身が後で変わらないよう、正確なバージョンのタグ（付け直し禁止）か、コミットの SHA で呼ぶ。

## 作る人に任せること

- 見本アプリを Mac と Windows で束ねるのに要る、細かい設定（アイコンなど）
- テストの書き方と、スクリプトのパッケージの細かい設定
