# #341 現金の無い決算や予想の修正が最新でも、ネットキャッシュと時価総額を計算する

## 仮説
時価総額が計算できない会社が約 280 社減り、清原流と合流の候補から現金の多い会社が漏れなくなる。

## 確かめ方
- `batch/tests/expected/m1_latest_disclosure.json` の 9 例が `test_metrics_disclosure.py` で一致する。
- 次回の日次バッチ後に、`metrics_daily` で `market_cap` が null の銘柄数が減り、`net_cash_as_of` が入る。

## 結果（マージ後に記入）
- マージ日:
- 自己修復の回数:
- 仮説は: まだわからない
- メモ: 選び方は `metrics/disclosure.py` の `resolve_latest` の 1 か所。日次・過去分・EDINET の 3 か所が使う。
