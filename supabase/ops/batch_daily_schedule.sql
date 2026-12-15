-- M6: 日次処理（Batch daily）を、Supabase から毎営業日 18:00（日本時間）に起動する。
--
-- GitHub Actions の定時実行（cron）は、このリポジトリでは 15〜21 時間遅れたり、飛ばされたりする。
-- そこで Supabase の pg_cron と pg_net から、GitHub の API（workflow_dispatch）を呼んで起動する。
-- GitHub 側の cron は予備として残す（2 回動いても、2 回目は「処理済み」で終わる）。
--
-- 使い方（docs/setup.md の 8-2）:
--   1. GitHub で、このリポジトリの Actions だけを Read and write にした fine-grained token を作る。
--   2. SQL Editor で、次の 1 行の <トークン> を書き換えて実行する（トークンはチャットや issue に貼らない）。
--        select vault.create_secret('<トークン>', 'github_dispatch_token');
--      作り直すときは: select vault.update_secret(
--        (select id from vault.secrets where name = 'github_dispatch_token'), '<新しいトークン>');
--   3. このファイルの中身をすべて SQL Editor で実行する。何度実行しても安全。
--
-- CI の RLS テスト（素の PostgreSQL）には pg_cron が無いため、migrations/ には置かない。

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Data API に公開されないスキーマに置く（anon や authenticated からは呼べない）
create schema if not exists ops;
revoke all on schema ops from public, anon, authenticated;

create or replace function ops.dispatch_batch_daily()
returns bigint
language sql
security definer
set search_path = ''
as $$
  select net.http_post(
    url := 'https://api.github.com/repos/Yuichi0515/jp-smallcap-review/actions/workflows/batch-daily.yml/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets where name = 'github_dispatch_token'
      ),
      'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'jp-smallcap-review-scheduler',
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object('ref', 'main')
  );
$$;

revoke all on function ops.dispatch_batch_daily() from public, anon, authenticated;

-- pg_cron の時刻は UTC。09:00 UTC = 18:00 JST（平日）。同じ名前なら上書きされる。
select cron.schedule('batch-daily-dispatch', '0 9 * * 1-5', 'select ops.dispatch_batch_daily()');
