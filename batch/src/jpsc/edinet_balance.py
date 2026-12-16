"""有報・半期報告書の CSV の行から、有利子負債・棚卸資産・総資産を取り出す（日本基準）。"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation

PREFIX = "jppfs_cor:"
# 時点: 有報は「当期末」、半期報告書は「当中間期末」
RELATIVE_YEAR = {"120": "当期末", "130": "当期末", "160": "当中間期末", "170": "当中間期末"}
CONSOLIDATED = "連結"
INDIVIDUAL = "個別"
# リース債務は含めない
DEBT_ELEMENTS = (
    "ShortTermLoansPayable",
    "CommercialPapersLiabilities",
    "CurrentPortionOfBonds",
    "CurrentPortionOfLongTermLoansPayable",
    "BondsPayable",
    "ConvertibleBondTypeBondsWithSubscriptionRightsToShares",
    "LongTermLoansPayable",
)
INVENTORY_PARTS = (
    "MerchandiseAndFinishedGoods",
    "Merchandise",
    "FinishedGoods",
    "WorkInProcess",
    "RawMaterialsAndSupplies",
    "RawMaterials",
    "Supplies",
    "CostsOnUncompletedConstructionContracts",
)
NO_BALANCE_SHEET = "日本基準の貸借対照表が無い"


class BalanceError(ValueError):
    """値を取り出せない書類（日本基準でない、対象外の書類種別など）。"""


@dataclass(frozen=True)
class Balance:
    consolidated: bool
    interest_bearing_debt: int | float
    debt_items: dict[str, int | float] = field(default_factory=dict)
    inventories: int | float = 0
    total_assets: int | float | None = None


def _number(text: str) -> Decimal | None:
    try:
        return Decimal(text.replace(",", "").strip())
    except InvalidOperation:
        return None


def _plain(value: Decimal) -> int | float:
    return int(value) if value == value.to_integral_value() else float(value)


def _is_whole_entity(context_id: str) -> bool:
    """セグメントなどの軸つきの行（…Member）を除く。個別の軸だけは許す。"""
    return "Member" not in context_id or context_id.endswith("_NonConsolidatedMember")


def extract_balance(rows: list[dict[str, str]], doc_type_code: str) -> Balance:
    """CSV の行から貸借対照表の値を取り出す。取り出せなければ BalanceError。"""
    period = RELATIVE_YEAR.get(doc_type_code)
    if period is None:
        raise BalanceError(f"対象外の書類種別: {doc_type_code}")

    values: dict[str, dict[str, Decimal]] = {CONSOLIDATED: {}, INDIVIDUAL: {}}
    for row in rows:
        element = row["element_id"]
        scope = row["consolidated"]
        if not element.startswith(PREFIX) or row["relative_year"] != period:
            continue
        if scope not in values or not _is_whole_entity(row["context_id"]):
            continue
        number = _number(row["value"])
        if number is None:
            continue
        values[scope].setdefault(element[len(PREFIX) :], number)

    # 連結の行があれば連結、無ければ個別
    scope = CONSOLIDATED if values[CONSOLIDATED] else INDIVIDUAL
    found = values[scope]
    if "Assets" not in found:
        raise BalanceError(NO_BALANCE_SHEET)

    debt = {name: _plain(found[name]) for name in DEBT_ELEMENTS if name in found}
    total_debt = sum((found[name] for name in DEBT_ELEMENTS if name in found), Decimal(0))
    if "Inventories" in found:
        inventories = found["Inventories"]
    else:
        inventories = sum((found[n] for n in INVENTORY_PARTS if n in found), Decimal(0))
    return Balance(
        consolidated=scope == CONSOLIDATED,
        interest_bearing_debt=_plain(total_debt),
        debt_items=debt,
        inventories=_plain(inventories),
        total_assets=_plain(found["Assets"]),
    )
