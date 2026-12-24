# #270 Web: 会社名を出す関数 stockLabel の重複を 1 つにまとめる

## 仮説
`stockLabel` が `lib/stocks/label.ts` の 1 つだけになれば、会社名とコードの取り違えによる不具合を防げる。

## 確かめ方
`grep -rn "function stockLabel" web/src` が 1 件だけで、画面の表示が変わらないこと。

## 結果（マージ後に記入）
- マージ日:
- 自己修復の回数:
- 仮説は: まだわからない
- メモ:
