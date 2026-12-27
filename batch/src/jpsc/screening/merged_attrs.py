"""合流戦略の属性（上場年数、創業者の在任、平均年齢、役員の持株比率）を付ける。

その日までに提出された書類だけから決める。過去検証（backtest.run）と
日次のスクリーニング（screening.run）の両方から使う。
"""

from __future__ import annotations

import datetime as dt
import time
from collections.abc import Callable
from typing import Any

from jpsc.edinet_metrics import owner_ratio

DOC_CHUNK = 100  # in_ で 1 回に問い合わせる書類の数
DAYS_PER_YEAR = 365.25
JST = dt.timezone(dt.timedelta(hours=9))
READ_ATTEMPTS = 3  # 1 回の問い合わせの試行回数
READ_RETRY_WAIT_SEC = 2.0


def retry(fn: Callable[[], Any]) -> Any:
    """一時的な通信エラーや時間切れに備えて、3 回まで待って再試行する。"""
    for attempt in range(1, READ_ATTEMPTS + 1):
        try:
            return fn()
        except Exception:  # 通信の切断や時間切れは再試行する
            if attempt == READ_ATTEMPTS:
                raise
            time.sleep(READ_RETRY_WAIT_SEC * attempt)


def jst_date(value: Any) -> str | None:
    """timestamptz の文字列を日本時間の日付（YYYY-MM-DD）にする。値が無ければ None。"""
    if not value:
        return None
    ts = dt.datetime.fromisoformat(str(value))
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=JST)
    return ts.astimezone(JST).date().isoformat()


class MergedAttrs:
    """合流戦略の属性を、その日までに提出された書類だけから付ける。"""

    def __init__(self, supabase: Any):
        from jpsc.screening.run import _fetch_all  # run.py からも読まれるので遅らせる

        self.profiles: dict[str, list[dict[str, Any]]] = {}
        rows = retry(
            lambda: _fetch_all(
                lambda: (
                    supabase.table("company_profiles")
                    .select("code,period_end,submitted_at,listed_on,founder_active,average_age")
                    .order("code")
                    .order("period_end")
                )
            )
        )
        for p in rows:
            p["submitted"] = jst_date(p.get("submitted_at"))
            self.profiles.setdefault(p["code"], []).append(p)
        # 大株主は書類（doc_id）ごとにまとめ、書類の提出日で見える日を決める
        holders = retry(
            lambda: _fetch_all(
                lambda: supabase.table("shareholders").select("*").order("code").order("id")
            )
        )
        doc_ids = sorted({h["doc_id"] for h in holders})
        submitted: dict[str, str | None] = {}
        for i in range(0, len(doc_ids), DOC_CHUNK):
            part = doc_ids[i : i + DOC_CHUNK]
            docs = retry(
                lambda part=part: (
                    supabase.table("edinet_documents")
                    .select("doc_id,submitted_at")
                    .in_("doc_id", part)
                    .execute()
                    .data
                    or []
                )
            )
            submitted.update({d["doc_id"]: jst_date(d.get("submitted_at")) for d in docs})
        # code -> [(提出日, as_of, doc_id, その書類の行)]
        self.docs: dict[str, list[tuple[str, str, str, list[dict[str, Any]]]]] = {}
        by_doc: dict[tuple[str, str], list[dict[str, Any]]] = {}
        for h in holders:
            by_doc.setdefault((h["code"], h["doc_id"]), []).append(h)
        for (code, doc_id), doc_rows in by_doc.items():
            day = submitted.get(doc_id)
            if day:
                entry = (day, str(doc_rows[0]["as_of"]), doc_id, doc_rows)
                self.docs.setdefault(code, []).append(entry)

    def attrs(self, code: str, date: str) -> dict[str, Any]:
        profiles = self.profiles.get(code, [])
        seen = [p for p in profiles if p["submitted"] and p["submitted"] <= date]
        latest = max(seen, key=lambda p: str(p["period_end"]), default=None)
        # 上場日は変わらない事実なので、提出日に関わらず値のある最新の書類のものを使う
        with_listed = [p for p in profiles if p.get("listed_on")]
        newest = max(with_listed, key=lambda p: str(p["period_end"]), default=None)
        listed_years = None
        if newest:
            listed_on = dt.date.fromisoformat(str(newest["listed_on"])[:10])
            elapsed = (dt.date.fromisoformat(date) - listed_on).days
            listed_years = elapsed / DAYS_PER_YEAR if elapsed >= 0 else None
        visible = [d for d in self.docs.get(code, []) if d[0] <= date]
        best = max(visible, key=lambda d: (d[1], d[2]), default=None)
        age = latest.get("average_age") if latest else None
        return {
            "listed_years": listed_years,
            "founder_active": latest.get("founder_active") if latest else None,
            "average_age": float(age) if age is not None else None,
            "owner_ratio": owner_ratio(best[3]) if best else None,
        }
