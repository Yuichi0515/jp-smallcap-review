# #287 Web に合流戦略の選定ルールを作る

## 仮説
条件を変えたとき、候補がどう入れ替わるかを画面ですぐ見られる（そのために、バッチの `screen_merged` と同じ結果を出す関数を Web に用意する）。

## 確かめ方
`batch/tests/expected/m7_merged.json` の G1〜G4 で、`universe`、`cash_adjusted_per`、`future_score`、`unmet`、`merged` がバッチの期待値と 0.000001 以内で一致すること。

## 結果（マージ後に記入）
- マージ日:
- 自己修復の回数:
- 仮説は: まだわからない
- メモ:
