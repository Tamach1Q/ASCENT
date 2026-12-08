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
- 現時点で難易度の精密なスコアリング、学習履歴による適応出題、実問題300問の生成は手元で実行する。GUI・添削の使い方は下記。

Claude Code のCLI参考: https://code.claude.com/docs/en/overview

## 英語演習GUI（ローカル）

既存の ASCENT フォルダで最新ブランチを取得し、Node.js 20以上で以下を実行する。

```sh
node tools/english/server.mjs
```

ブラウザで http://127.0.0.1:8000/#english を開く。通常の python3 -m http.server ではAI添削・GUI生成は動かない。既に8000番ポートを使っている場合は停止するか、ASCENT_PORT=8001 node tools/english/server.mjs とし、表示されたURLを開く。127.0.0.1 と localhost、ポートが異なる場合は localStorage も異なるため、既存のASCENT学習ログは従来のURLからバックアップ・復元する。

- 既存の data/english/questions.json を直接読み込む。生成済みの問題を再生成する必要はない。
- 今日の3問は和訳・英訳を交互に1:2または2:1で選び、未回答優先。全問題・方向別・80点未満の復習も選択できる。
- 解答は複数行を自動保存。提出後、Claudeが採点し、総評・優先修正点・構文・模範解答・熟語・採点詳細を表示する。
- 回答履歴はブラウザの ascent.english.v1 に保存する。既存の学習ログとは別で、英語画面からJSONをバックアップできる。旧CLIの attempts.jsonl は自動移行しない。
- 「不足分を300問まで生成」は既存の承認済み問題を保持し、和訳・英訳を各150問まで補う。生成・校閲・承認分登録を最大3巡行う。残りがあれば再実行して再開できる。
- GUIの生成と添削は同時実行しない。生成中はサーバーのターミナルを閉じない。Claudeのプラン利用上限や出力不正等で停止した場合、ログを確認して再実行する。
- コマンドで追加生成する場合はサーバー側の生成処理を停止した状態で `node tools/english/topup.mjs`。作業は tools/english/work-300/ に保存される。別の生成バッチで同時に問題バンクを書き換えない。

既定のAIコマンドは `claude -p --output-format text --tools ""`。Claude Code CLIがインストール済みで利用可能であること。必要なら ASCENT_AI_COMMAND および ASCENT_REVIEW_COMMAND にJSON配列形式のローカル実行コマンドを設定する。ユーザーの解答と問題は使用するAIに送信される。デフォルトではサーバーは127.0.0.1のみで待ち受け、同一オリジンのPOSTのみを受理し、問題バンクの解答を出題APIに含めない。インターネットに公開するための認証・利用制限等は未実装。

テスト: `node --test tools/english/*.test.mjs`。模擬AIによるサーバー/生成の統合試験であり、実Claudeとの接続、ブラウザでの実操作や教育的採点精度の検証は別途必要。
