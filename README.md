# ASCENT

Make progress visible. 大学編入に向けた、記録の負担が小さい学習管理アプリです。

## 使い方

1. 右上の「＋ 学習を記録」から、日付・教材・分数を入力（キーボード N でも開けます）。
2. ロードマップで章・範囲ごとの「1周」と現在の習熟度を更新します。毎日更新する必要はありません。
3. 過去問を解いたら、試験名・年度・科目・得点と満点を登録します。
4. 設定で週間目標や目標日を変更し、定期的にJSONバックアップを保存してください。

初期教材は編入数学徹底研究（18章）、数学／徹底演習 第3版、新 応用数学、および物理・英語の候補教材です。第1章微分法のみ学習中として表示し、完了実績や勉強時間は登録していません。教材・範囲は編集可能。一部の範囲は公式の目次ではなく学習分野ごとの仮分類です。過去問の問題本文は含みません。

## 実装

- HTML / CSS / Vanilla JavaScript。ビルド不要、外部ライブラリ・外部APIなし。
- レスポンシブUI（デスクトップのサイドバー、モバイルの下部ナビゲーション）。
- 学習時間の後入力、最近の教材優先、今日/昨日、分数のクイック選択、編集・削除・Undo。
- 累積時間、週間目標、日別・教科別の集計、26週間のヒートマップ、累積時間推移。
- 教材の一巡履歴と習熟度（未評価・自力・定着）を独立して管理。
- 過去問の得点、時間制限の有無、復習・添削の記録。
- localStorage (ascent.v1)、JSONバックアップ・復元、CSV出力。

## 起動・公開

ローカルではリポジトリをcloneして index.html をブラウザで開くか、下記を実行します。

```sh
python3 -m http.server 8000
```

http://localhost:8000 を開いてください。

GitHub Pages: Settings → Pages → Build and deployment → Source: Deploy from a branch → main / (root) → Save。

公開URL（Pages有効化後）: https://tamach1q.github.io/ASCENT/

## データと注意点

学習記録はブラウザのローカルストレージに保存され、GitHubに送信されません。端末間同期はありません。ブラウザデータの削除、別ブラウザ・別URLへの移行前にはJSONバックアップを保存してください。復元は現在のデータを置換します。

初期の週間目標は仮に12時間。試験日は未設定です。習熟度は自己評価であり、合格可能性の予測ではありません。

## Design references

- [Studyplus](https://www.studyplus.jp/) — 教材別の手動記録
- [ときなお](https://panorooma.app/tokinao) — 紙教材の習熟管理
- [Study Tracker](https://github.com/talon270/study-tracker) — 活動ヒートマップ・バックアップ
- [Anki](https://apps.ankiweb.net/) — 想起できるかによる評価
- [Open Learner Models review](https://doi.org/10.1016/j.compedu.2020.103878)
- [目標進捗モニタリングのメタ分析](https://doi.org/10.1037/bul0000025)

参考サービスのコードや画像をコピーせず、独自に実装しています。

## 教材の参考情報

- [東京大学 工学部 編入学](https://www.t.u-tokyo.ac.jp/study-at-utokyo/foe/transfer)
- [数学／徹底演習 第3版](https://www.morikita.co.jp/index.php/books/mid/004873)
- [新 応用数学](https://www.dainippon-tosho.co.jp/college_math/applied.html)
- [弱点克服 大学生の初等力学](https://www.tokyo-tosho.co.jp/02376/)
- [英作文ハイパートレーニング 和文英訳編](https://www.kirihara.co.jp/product/detail/207785/)
