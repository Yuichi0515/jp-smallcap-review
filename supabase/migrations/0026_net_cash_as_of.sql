-- ネットキャッシュの計算に使った決算の期末日を残す。
-- 第 1・第 3 四半期の短信には現金の項目が無いことが多く、少し前の決算の現金を使うことがあるため、
-- 画面でいつの時点の値かを示せるようにする。既存の行は null のまま（計算し直すと入る）。
alter table metrics_daily add column if not exists net_cash_as_of date;
alter table metrics_edinet_daily add column if not exists net_cash_as_of date;
