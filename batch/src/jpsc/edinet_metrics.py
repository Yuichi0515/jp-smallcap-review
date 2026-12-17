"""フェーズ 2 の指標: 現実的なネットキャッシュ、修正 PER、清原流の 3 段階判定、棚卸資産の警告、オーナー比率。

定義は batch/tests/expected/README.md の「フェーズ 2 の EDINET 指標」のとおり。
DB には触らない純粋な関数。値が無い・定義できないときは例外にせず None を返す。
日次処理（metrics_daily）へのつなぎ込みは、M6 の試運転（〜12/29）の後に別の issue で行う。
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import date
from typing import Any

from jpsc.metrics.valuation import KIYOHARA_NONE, KIYOHARA_ULTIMATE_1X, calc_valuation

KIYOHARA_REALISTIC_05X = "realistic_0_5x"
REALISTIC_NC_RATIO = 0.5  # 現実的な 0.5 倍超え
ULTIMATE_NC_RATIO = 1.0  # 究極の 1 倍超え
INVENTORY_HEAVY_RATIO = 0.3  # 資産の中身が悪い（棚卸資産が総資産の 30% 以上）
FLAG_INVENTORY_HEAVY = "inventory_heavy"


def _num(row: Mapping[str, Any] | None, key: str) -> float | None:
    """行から数値を取り出す。無い・None なら None。"""
    if not row:
        return None
    value = row.get(key)
    return None if value is None else float(value)


def _net_profit(latest: Mapping[str, Any] | None, fy: Sequence[Mapping[str, Any]]) -> float | None:
    """PER と同じ純利益。今期予想が無ければ直近通期の実績。"""
    value = _num(latest, "forecast_net_profit")
    if value is None and fy:
        value = _num(fy[0], "net_profit")
    return value


def kiyohara_level(ultimate_ratio: float | None, realistic_ratio: float | None) -> str | None:
    """清原流の 3 段階判定。究極を優先し、どちらの比率も無ければ None。"""
    if ultimate_ratio is not None and ultimate_ratio >= ULTIMATE_NC_RATIO:
        return KIYOHARA_ULTIMATE_1X
    if realistic_ratio is not None and realistic_ratio >= REALISTIC_NC_RATIO:
        return KIYOHARA_REALISTIC_05X
    if ultimate_ratio is None and realistic_ratio is None:
        return None
    return KIYOHARA_NONE


def owner_ratio(holders: Sequence[Mapping[str, Any]] | None) -> float | None:
    """役員でもある大株主の持株比率の合計。

    shareholders の行が 1 つも無ければ None（未取り込み）。行はあるが役員の大株主がいなければ 0。
    大株主に入っていない役員（ratio が None）は数えない。
    """
    if not holders:
        return None
    ratios = [h["ratio"] for h in holders if h.get("is_officer") and h.get("ratio") is not None]
    return sum((float(r) for r in ratios), 0.0)


def calc_edinet_metrics(
    close: float | None,
    latest: Mapping[str, Any] | None,
    fy: Sequence[Mapping[str, Any]] | None,
    balance: Mapping[str, Any] | None,
    holders: Sequence[Mapping[str, Any]] | None,
) -> dict[str, Any]:
    """終値、J-Quants の決算、EDINET の balance_details と shareholders から指標を計算する。

    close、latest、fy は calc_valuation と同じ。
    balance: balance_details の 1 行（interest_bearing_debt、inventories、total_assets）
    holders: shareholders の、ある書類の行の一覧（ratio、is_officer）
    """
    fy = list(fy or [])
    val = calc_valuation(close, latest, fy)
    market_cap = val["market_cap"]

    cash = _num(latest, "cash_eq")
    debt = _num(balance, "interest_bearing_debt")
    nc_realistic = cash - debt if cash is not None and debt is not None else None

    nc_ratio = None
    if nc_realistic is not None and market_cap is not None and market_cap != 0:
        nc_ratio = nc_realistic / market_cap

    # 修正 PER の分子（事業の値段）はマイナスでもそのまま。分母の純利益が 0 以下なら計算しない
    adjusted_per = None
    net_profit = _net_profit(latest, fy)
    if nc_realistic is not None and market_cap is not None and net_profit and net_profit > 0:
        adjusted_per = (market_cap - nc_realistic) / net_profit

    inventory_ratio = None
    inventories = _num(balance, "inventories")
    total_assets = _num(balance, "total_assets")
    if inventories is not None and total_assets is not None and total_assets > 0:
        inventory_ratio = inventories / total_assets

    flags: list[str] = []
    if inventory_ratio is not None and inventory_ratio >= INVENTORY_HEAVY_RATIO:
        flags.append(FLAG_INVENTORY_HEAVY)

    return {
        "nc_realistic": nc_realistic,
        "nc_ratio_realistic": nc_ratio,
        "adjusted_per": adjusted_per,
        "kiyohara_level": kiyohara_level(val["nc_ratio_ultimate"], nc_ratio),
        "inventory_ratio": inventory_ratio,
        "edinet_flags": flags,
        "owner_ratio": owner_ratio(holders),
    }


def _to_date(value: Any) -> date | None:
    """'2026-06-25' や '2026-06-25T09:00:00+09:00' の先頭 10 文字を日付にする。"""
    if value is None:
        return None
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


def pick_balance(
    rows: Sequence[Mapping[str, Any]], metric_date: str | date
) -> Mapping[str, Any] | None:
    """対象日までに提出された balance_details のうち、期末日がいちばん新しい行を返す。

    提出日（submitted_at）が無い行や対象日より後の行は使わない（後から分かった数字を使わないため）。
    """
    day = _to_date(metric_date)
    usable = [r for r in rows if (s := _to_date(r.get("submitted_at"))) is not None and s <= day]
    if not usable:
        return None
    return max(usable, key=lambda r: str(r["period_end"]))
