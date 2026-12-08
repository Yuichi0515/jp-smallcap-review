"""M1 の指標: 時価総額、PER・PBR・PSR、配当、成長率、ネットキャッシュ、警告フラグ。

定義は batch/tests/expected/README.md のとおり。DB には触らない純粋な関数。
値が無い・定義できないときは例外にせず None を返す。
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

KIYOHARA_ULTIMATE_1X = "ultimate_1x"
KIYOHARA_NONE = "none"

# 「還元の意思がない」の判定しきい値
NO_RETURN_NC_RATIO = 0.5
NO_RETURN_PAYOUT = 0.10


def _num(row: Mapping[str, Any] | None, key: str) -> float | None:
    """行から数値を取り出す。無い・None なら None。"""
    if not row:
        return None
    value = row.get(key)
    return None if value is None else float(value)


def _ratio_positive(numerator: float | None, denominator: float | None) -> float | None:
    """分母が正のときだけ割り算する。"""
    if numerator is None or denominator is None or denominator <= 0:
        return None
    return numerator / denominator


def _growth(current: float | None, previous: float | None) -> float | None:
    """前期比の成長率。前期が 0 以下、または値が無ければ None。"""
    if current is None or previous is None or previous <= 0:
        return None
    return current / previous - 1


def _both_negative(a: float | None, b: float | None) -> bool:
    return a is not None and b is not None and a < 0 and b < 0


def calc_valuation(
    close: float | None,
    latest: Mapping[str, Any] | None,
    fy: Sequence[Mapping[str, Any]] | None,
) -> dict[str, Any]:
    """ある日の終値と決算の数字から 12 項目の指標を計算する。

    close: 終値
    latest: 最新の開示（貸借対照表、株数、今期予想）
    fy: 直近通期と前期の実績（新しい順。1 つだけでもよい）
    """
    fy = list(fy or [])
    cur = fy[0] if len(fy) >= 1 else None
    prev = fy[1] if len(fy) >= 2 else None
    close = None if close is None else float(close)

    shares = _num(latest, "shares_outstanding")  # 自己株式を含む
    market_cap = shares * close if shares is not None and close is not None else None

    # PER・配当性向の純利益、PSR の売上、配当は、会社予想が無ければ直近通期の実績
    net_profit = _num(latest, "forecast_net_profit")
    if net_profit is None:
        net_profit = _num(cur, "net_profit")
    sales = _num(latest, "forecast_sales")
    if sales is None:
        sales = _num(cur, "sales")
    dividend = _num(latest, "forecast_dividend_annual")
    if dividend is None:
        dividend = _num(cur, "dividend_annual")

    per = _ratio_positive(market_cap, net_profit)
    pbr = _ratio_positive(market_cap, _num(latest, "shareholders_equity"))
    psr = _ratio_positive(market_cap, sales)

    dividend_yield = None
    if dividend is not None and close is not None and close > 0:
        dividend_yield = dividend / close

    payout_ratio = None
    if dividend is not None and shares is not None:
        payout_ratio = _ratio_positive(dividend * shares, net_profit)

    sales_growth = _growth(_num(cur, "sales"), _num(prev, "sales"))
    op_growth = _growth(_num(cur, "op_income"), _num(prev, "op_income"))

    cash = _num(latest, "cash_eq")
    assets = _num(latest, "total_assets")
    equity = _num(latest, "equity")
    nc_ultimate = None
    if cash is not None and assets is not None and equity is not None:
        nc_ultimate = cash - (assets - equity)
    nc_ratio = None
    if nc_ultimate is not None and market_cap is not None and market_cap != 0:
        nc_ratio = nc_ultimate / market_cap

    kiyohara_level = None
    if nc_ratio is not None:
        kiyohara_level = KIYOHARA_ULTIMATE_1X if nc_ratio >= 1.0 else KIYOHARA_NONE

    flags: list[str] = []
    if _both_negative(_num(cur, "cfo"), _num(prev, "cfo")):
        flags.append("burning_cash")
    if nc_ratio is not None and nc_ratio >= NO_RETURN_NC_RATIO:
        low_payout = payout_ratio is not None and payout_ratio < NO_RETURN_PAYOUT
        if dividend == 0 or low_payout:
            flags.append("no_return")
    if _both_negative(_num(cur, "op_income"), _num(prev, "op_income")):
        flags.append("op_loss_streak")

    return {
        "market_cap": market_cap,
        "per": per,
        "pbr": pbr,
        "psr": psr,
        "dividend_yield": dividend_yield,
        "payout_ratio": payout_ratio,
        "sales_growth": sales_growth,
        "op_growth": op_growth,
        "nc_ultimate": nc_ultimate,
        "nc_ratio_ultimate": nc_ratio,
        "kiyohara_level": kiyohara_level,
        "trap_flags": flags,
    }
