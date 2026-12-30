# 障害時の対応手順

毎営業日 18:00（日本時間）に、次の順で動きます。

1. Supabase の pg_cron が GitHub の **Batch daily** を起動する（予備として GitHub の cron も残している）
2. **Batch daily**: 銘柄・日足・決算の取り込みと指標の保存（約 65 分、上限 120 分）。取りこぼした営業日があれば、古い順に追いかけて処理する
3. **Batch screening**: 候補の保存、短期見通しの保存と答え合わせ、通知の判定とスマホへの送信

取りこぼしの追いかけは #137、失敗のスマホ通知は #138 で入ります（マージ前は、失敗は issue の自動起票だけで知らせます）。

どちらかが失敗すると、`ai-on-failure.yml` が「自動起票: 「<名前>」が失敗」という issue を作り、実装役が直します。画面は前日までのデータを表示し続けます。

## まず見るところ

| 見る場所 | 分かること |
| --- | --- |
| GitHub の **Actions** | どのワークフローの、どの手順で失敗したか（ログに「<段階>に失敗しました（<例外の型>）」と出る） |
| **Issues** の `ai-auto` ラベル | 自動起票と、実装役の対応状況 |
| `needs-human` ラベル | 自己修復の上限（4 回）に達した issue。下の表を見て対応し、補足をコメントしてからラベルを外し、`ai-task` を付け直す |

## よくある失敗と対応

| 症状（ログ） | 原因 | 対応 |
| --- | --- | --- |
| `HTTP 401` / `HTTP 403`（J-Quants） | API キーの誤り、プランの期限切れ・支払いの失敗 | J-Quants のダッシュボードでプランとキーを確認し、GitHub Secrets の `JQUANTS_API_KEY` を更新して再実行 |
| `HTTP 429 が 3 回続きました` | 呼び出し回数の上限 | `JQUANTS_PLAN` の値が契約中のプランと合っているか確認（Light なのに `free` のままだと遅いだけで失敗はしない。逆は失敗する） |
| `HTTP 5xx`、`ConnectError`、`RemoteProtocolError` | J-Quants か Supabase の一時的な障害 | Actions の **Re-run failed jobs**。何度実行しても結果は同じ |
| `cancelled`（120 分で打ち切り） | 処理の遅れ（通信が遅い、取りこぼしの追いかけ） | もう一度 **Run workflow**。続くなら issue に「時間切れが続く」と書く |
| Supabase に接続できない | 無料プランの一時停止（7 日使われないと止まる）、障害 | Supabase のダッシュボードで **Restore project** を押し、再実行 |
| 通知が届かない（Actions は緑） | Firebase の鍵、端末の登録、通知の許可 | Actions のログに「Firebase の鍵が無いため送信を飛ばしました」が無いか確認。Web の `/notifications` には届いているはず |

## 取りこぼしが多い

Batch daily が「取りこぼしが 6 営業日以上あります（<最初の日>〜<最後の日>）」で止まったとき（長い停止のあとや、Light への切り替え直後）:

1. **Actions → Batch backfill → Run workflow** で、開始日に <最初の日>、終了日に <最後の日> を入れて実行する
2. 終わったら **Actions → Batch daily → Run workflow** で、対象日に <最後の日> を入れて実行する
3. 次の 18:00 から自動に戻る

## 定時に起動しない

18:30 になっても Actions に Batch daily が出ないとき:

1. Supabase の SQL Editor で、起動の記録を見る。

   ```sql
   -- pg_cron が動いたか（status が succeeded なら OK）
   select start_time, status, return_message from cron.job_run_details
   order by start_time desc limit 5;
   -- GitHub の返事（status_code が 204 なら OK）
   select created, status_code, content from net._http_response
   order by created desc limit 5;
   ```

2. `status_code` が `401` なら、GitHub のトークンの期限切れか誤り。トークンを作り直し、`docs/setup.md` の 8-2 の `vault.update_secret` で入れ直す
3. 記録が何も無ければ、`supabase/ops/batch_daily_schedule.sql` をもう一度実行する
4. その日の分は **Actions → Batch daily → Run workflow**（対象日は空）で手動で起動する

## データベースの容量を減らす

Supabase の無料プランは、データベースが 500 MB まで。**Batch prune prices** が毎月 2 日に、当月の月初から 13 か月さかのぼった月初より前の日足（`daily_prices`）を消す。

- 消す行数だけ見る: **Actions → Batch prune prices → Run workflow**（`dry_run` にチェックのまま）
- すぐ消す: 同じ画面で `dry_run` のチェックを外して実行する
- 最初の 1 回だけ、消したあとに SQL Editor で `vacuum full daily_prices;` を実行する。自動の vacuum は空いた場所を再利用するだけで、データベースの大きさの数字は下がらない。実行中は `daily_prices` が読み書きできないので、18:00 の日次処理と重ならない時間にする
- 消したあとは「残した最古の日から 250 営業日後」より前の指標を計算し直せない（`jpsc.metrics.compute.PRICE_DAYS`）。古い期間の指標を計算し直すときは、先に済ませる

## 止める・戻す

- 日次処理を止める: `select cron.unschedule('batch-daily-dispatch');`（再開は `batch_daily_schedule.sql` を再実行）。GitHub 側は **Actions → Batch daily → … → Disable workflow**
- Free に戻す: Variables の `JQUANTS_PLAN` を `free` にする
- AI の自動マージを止める: Variables の `AI_AUTO_MERGE` を `false` にする
