-- フェーズ2: EDINET の取り込みと指標・カタリスト通知（Batch EDINET）を、Supabase から平日 22:00（日本時間）に起動する。
--
-- GitHub Actions の定時実行（cron）は、このリポジトリでは何時間も遅れたり飛ばされたりするため、
-- 日次処理（batch_daily_schedule.sql）と同じく、pg_cron と pg_net から workflow_dispatch で起動する。
-- GitHub 側の cron は予備として残す（何度動いても結果は同じ）。
--
-- 前提: batch_daily_schedule.sql を実行済みで、vault に github_dispatch_token がある（docs/setup.md の 8-2）。
-- 使い方: このファイルの中身をすべて SQL Editor で実行する。何度実行しても安全。

create or replace function ops.dispatch_batch_edinet()
returns bigint
language sql
security definer
set search_path = ''
as $$
  -- Batch EDINET は from と to が必須の入力のため、日本時間の 4 日前から今日までを渡す
  select net.http_post(
    url := 'https://api.github.com/repos/Yuichi0515/jp-smallcap-review/actions/workflows/batch-edinet.yml/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets where name = 'github_dispatch_token'
      ),
      'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'jp-smallcap-review-scheduler',
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object(
      'ref', 'main',
      'inputs', jsonb_build_object(
        'from', to_char((now() at time zone 'Asia/Tokyo')::date - 4, 'YYYY-MM-DD'),
        'to', to_char((now() at time zone 'Asia/Tokyo')::date, 'YYYY-MM-DD')
      )
    )
  );
$$;

revoke all on function ops.dispatch_batch_edinet() from public, anon, authenticated;

-- pg_cron の時刻は UTC。13:00 UTC = 22:00 JST（平日）。同じ名前なら上書きされる。
select cron.schedule('batch-edinet-dispatch', '0 13 * * 1-5', 'select ops.dispatch_batch_edinet()');
