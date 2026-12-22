# rust.yml を Mac と Windows でも動かせるようにする（設計）

- 日付：2026-12-22
- イシュー：#10
- 大きさ：小さな変更（入力値1つの追加。`v1.1.0`）

## 目的

display-control（DDC/CI でモニターの入力を切り替える Tauri アプリ）は、OS ごとに別のコードを書く（Mac は IOKit の I2C と IOAVService、Windows は NVAPI）。`rust.yml` は `ubuntu-latest` でしか動かないため、そのコードが CI で一度もビルド・lint・テストされない。Mac・Windows 用のコードが壊れたら、リリースのときではなく、プッシュの時点で気づけるようにする。

## やること・やらないこと

- やる：`rust.yml` に、動かす環境を選ぶ入力値を足す。Mac と Windows でも、`mise install`・`bun install --frozen-lockfile`・`bun run build`・`cargo fmt --check`・`cargo clippy -- -D warnings`・`cargo test` が通るようにする
- やる：このリポジトリの CI で、`rust` を毎回3つの OS で動かす
- やらない：`web.yml`・`worker.yml`・`supabase.yml`・`secrets.yml` を複数の OS に対応させること（OS ごとに違うコードがあるのは Rust 側だけ）
- やらない：アプリのビルド成果物（インストーラーなど）を作ること。それは2回目のリリースのワークフローで扱う
- 失敗の条件：既定の動き（入力値を省いた呼び出し）が変わり、今のアプリの CI が変わったり壊れたりすること

## 前提の見直し

1回目の設計書には「費用：無料。MacとWindowsの実行はリリース時だけ」とあり、失敗の条件にも「MacやWindowsの実行で時間を使いすぎ、無料の範囲を超える心配が出る」を挙げていた。しかし、公開リポジトリが標準の GitHub ホストのランナーを使う分は、Mac と Windows を含めて無料で上限もない（[GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)。2026-01 の料金改定でも変わっていない）。有料になるのは大きいランナー（larger runners）だけ。

そのため、お金の面の決まりは「公開リポジトリで標準のランナーを使う」に置き換える。Mac・Windows を毎回流すかどうかで変わるのは CI の待ち時間だけなので、いつ流すかは呼ぶ側が決める。「重いものを main へのマージ時やリリース時だけ流す分け方」は、2回目に相談する項目として残す。

## 検討した案

| 分かれ道 | 案 | 選んだ案 | 理由 |
| --- | --- | --- | --- |
| このリポジトリの CI で Mac・Windows を流す頻度 | A. 毎回3つの OS / B. 今回だけ確かめ、ふだんは Linux だけ | A（持ち主が選んだ） | Mac・Windows 側を壊す変更（アクションの更新など）に、タグを付ける前に気づける。プッシュの少ないリポジトリで、費用もかからない。待ち時間が延びるのは受け入れる |
| OS の選び方 | 入力値 `runs-on`（文字列） / `os: linux\|macos\|windows` のような選択肢 | `runs-on` | イシューの例のとおり。ランナーのラベルをそのまま渡せるので、`macos-15` のような版の固定も呼ぶ側でできる |
| Windows のシェルの違い | 手順ごとに `shell: bash` / ジョブ全体の `defaults.run.shell: bash` | ジョブ全体 | どの OS でも同じに動き、手順を足すときに付け忘れない。GitHub の Windows ランナーには Git Bash が入っている |

## 決めた中身

- `rust.yml` に入力値 `runs-on`（文字列、既定 `ubuntu-latest`）を足し、ジョブの `runs-on` に渡す。入力値を省いた呼び出しの動きは今と同じ
- ジョブの `defaults.run.shell` を `bash` にする
- Tauri の Linux 用システムパッケージの手順（`apt-get`）は `if: runner.os == 'Linux'` のときだけ動かす。Mac と Windows は、ランナーに入っているもの（Xcode のコマンドラインツール、MSVC、WebView2）で足りる
- `timeout-minutes`（今は30分）は、最初の実行で Windows と Mac にかかった時間を見て、足りなければ広げる
- このリポジトリの `ci.yml` は、`rust` ジョブを `strategy.matrix` で `ubuntu-latest`・`macos-latest`・`windows-latest` に並べ、`fail-fast: false` にする（1つの OS で失敗しても、ほかの OS の結果を見られるように）
- README：入力値の表に `runs-on` を足し、3つの OS に並べる呼び方の例を載せる
- 1回目の設計書：`rust.yml` の行に `runs-on` を足し、費用の決まりと失敗の条件を上の「前提の見直し」に合わせて直す
- マージ依頼で main に入れた後、`v1.1.0` のタグを付け、リリースノートに「入力値 `runs-on` の追加。省けば今と同じ」を書く

## 作業中にわかったこと（2026-12-22）

- Windows では、Tauri のビルド（tauri-build）が Windows のリソースを作るために `icons/icon.ico` を必要とする。`bundle.active` が `false` でも要る。見本アプリに `icon.ico` を足し、README の呼ぶ側の注意に書いた
- macOS のランナーで、`mise install` が aqua のツールを調べるときに GitHub の API の回数制限（認証なしは IP ごとに1時間60回）に当たって失敗した。mise-action はトークンを自分の中だけで使い、後の手順に渡さないため。`rust.yml` の `mise install` の手順にだけ、読み取り専用の `github.token` を `MISE_GITHUB_TOKEN` として渡す。ほかの4本の同じ穴は #11 で直す

## 作る人に任せること

- Mac・Windows で何かが通らなかったときの直し方（例：見本アプリの `mise.toml` にある supabase・gitleaks が Windows で入らない場合など）。直すときは、既定の Linux の動きを変えないこと
