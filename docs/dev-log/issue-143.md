# #143 フェーズ2 E-2: EDINET の書類一覧を取り込む

## 仮説
有報・半期報告書・大量保有報告書の「まだ読んでいない一覧」が DB にたまり、後続の処理が書類を 1 件ずつ確実に処理できる（取りこぼしても再実行で追いつける）。

## 確かめ方
- `python -m jpsc.ingest.edinet_docs --date <日付>` を 2 回実行しても行が増えず、`processed_at` が消えないこと。
- `edinet_documents (doc_type_code, processed_at)` で `processed_at is null` の書類を種別ごとに引けること。

## 結果（マージ後に記入）
- マージ日:
- 自己修復の回数:
- 仮説は: まだわからない
- メモ:
