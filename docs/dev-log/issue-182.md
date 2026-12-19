# #182 EDINET: 役員の持株数の要素 ID を直す

## 仮説
役員の持株数の要素 ID を実際の EDINET の CSV に合わせ、Proposal の要素も読むと、役員の持株が取れるようになり、`metrics_edinet_daily` の `owner_ratio` が多くの銘柄で埋まる。

## 確かめ方
読み直し後、`shareholders` で `is_officer` が true の行の件数と、`owner_ratio` が null でない銘柄の数が増えているか。

## 結果（マージ後に記入）
- マージ日:
- 自己修復の回数:
- 仮説は: まだわからない
- メモ: 持株数の要素が無い役員は shares null の行にする（0 以下は従来どおり行にしない）。そのため、従来の「株式数が無い役員は行にしない」テストを置き換えた。
