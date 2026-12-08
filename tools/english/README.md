# ASCENT English — 問題生成 CLI

Node.js 20 以上。追加パッケージ、APIキーのリポジトリ登録、ASCENT本体のビルドは不要。AIはローカルのコマンドまたは手動で接続する。外部サービスの利用料・契約上の制限は利用者側で確認する。

## まず少量を作成して確認する

リポジトリルートで:

```sh
node --test tools/english/generator.test.mjs
node tools/english/cli.mjs plan
node tools/english/cli.mjs status
```

既定は和訳150・英訳150の300問。seed=42 で再現可能。同一の work 内で plan は上書きされない。別バッチを作る場合、前バッチを公開してから --work tools/english/work-next を指定する。並列で同じ work/bank を更新しない。

## 自動生成（Claude Code の例）

Claude Code CLI をインストール・ログイン済みの場合。stdin で指示を受け、stdout にJSON配列を返すコマンドなら他のモデルでも使える。生成と校閲は別のリクエストで行い、可能であれば異なるモデル・人間の校閲を使う。

```sh
node tools/english/cli.mjs generate --command '["claude","-p","--output-format","text"]' --limit 5 --batch-size 5
node tools/english/cli.mjs review --command '["claude","-p","--output-format","text"]' --limit 5 --batch-size 5
node tools/english/cli.mjs status
```

5問で内容・採点基準・熟語の使い方を人間が確認してから、--limit 300 等に増やす。--limit は今回処理する上限で、既存の処理済み項目は再生成しない。失敗したバッチはエラー終了し、それまでの正常な処理結果は保存される。同じコマンドで再開できる。認証や利用枠、AI出力の形式に依存するため、実モデルでの動作確認が必要。

reject の問題は `retry-rejected` でローカル archive に退避し、generate → review を再実行する。

## 手動・別のAIで生成する

```sh
node tools/english/cli.mjs prompt --stage generate --limit 5 --output tools/english/work/request.json
# request.json.txt の指示をAIに渡し、返されたJSON配列を response.json に保存
node tools/english/cli.mjs ingest --request tools/english/work/request.json --input tools/english/work/response.json
node tools/english/cli.mjs prompt --stage review --limit 5 --output tools/english/work/review-request.json
# review-request.json.txt を独立した校閲者に渡し、JSON配列を review-response.json に保存
node tools/english/cli.mjs ingest --request tools/english/work/review-request.json --input tools/english/work/review-response.json
```

校閲結果は draft のSHA-256に紐づく。校閲後に問題を変更すると承認は無効になる。保存前にバッチ全体を構造検証する。AIの返答に説明文を混ぜない（JSON配列のみ、単一のJSONコードフェンスは許容）。

## 問題バンク登録

```sh
node tools/english/cli.mjs publish
node tools/english/cli.mjs coverage --output tools/english/work/coverage.json
```

publish は原則、計画の全問題が校閲済み・accept でなければ失敗する。途中で合格したものだけ登録するなら明示的に `publish --partial` を使う。出力は data/english/questions.json。IDと翻訳対象の正規化文字列の重複を拒否する。既に同じ内容が登録されていれば再登録しない。

ローカル生成物は tools/english/work/（または work-*）に保存し、Gitから除外する。問題バンクは独自生成問題のみ。公開リポジトリに入れる前に人間が内容を点検すること。過去問本文は投入しない。

## 設計と限界

- 方向別に未出項目を優先し、S/A/Bの優先度、テーマとの親和性、出題済み回数を加味して選ぶ。文法・構文・語彙・熟語・表現の組み合わせは固定のスロット周期で分散する。
- 計画は各問に主技能3件、補助技能2件。補助技能は実際に問題に出現しない場合に省略できる。主技能が不自然なら校閲で棄却する。
- 初期300問の計画カバレッジはあくまで予定。実際の問題バンクの方向別・分類別・ID別カバレッジを coverage で計測する。未出S項目も一覧に出る。出題回数と習熟度は別物。
- 構造検証はID・分類・語数/言語の簡易判定・採点合計・根拠文字列・重複などを確認する。意味的同等性や類似問題、文法の正しさまでは自動保証できない。独立したAI校閲と人間の点検が必要。英訳は指定語句以外の自然な別解を許容する。
- 現時点で難易度の精密なスコアリング、学習履歴による適応出題、ASCENT UI、リアルタイム添削、実問題300問の生成は含まない。

Claude Code のCLI参考: https://code.claude.com/docs/en/overview
