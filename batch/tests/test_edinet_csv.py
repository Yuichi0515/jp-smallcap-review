import io
import zipfile

from jpsc.edinet_csv import find_value, read_csv_zip

HEADER = "要素ID\t項目名\tコンテキストID\t相対年度\t連結・個別\t期間・時点\tユニットID\t単位\t値"
CRP = "XBRL_TO_CSV/jpcrp030000-asr-001_X99999-000_2026-03-31_01_2026-06-25.csv"
AUD = "XBRL_TO_CSV/jpaud-aar-cn-001_X99999-000_2026-03-31_01_2026-06-25.csv"


def line(*cols):
    return "\t".join(cols)


def utf16_bom(lines):
    return "\r\n".join(lines).encode("utf-16")  # BOM 付き


def make_zip():
    crp = [
        HEADER,
        line(
            "jppfs_cor:Inventories",
            "棚卸資産",
            "CurrentYearInstant",
            "当期末",
            "連結",
            "時点",
            "JPY",
            "円",
            "1000",
        ),
        line(
            "jppfs_cor:Inventories",
            "棚卸資産",
            "Prior1YearInstant",
            "前期末",
            "連結",
            "時点",
            "JPY",
            "円",
            "900",
        ),
    ]
    aud = [HEADER, line("jpaud_cor:X", "監査", "c", "当期", "個別", "期間", "", "", "1")]
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(CRP, utf16_bom(crp))
        z.writestr(AUD, utf16_bom(aud))
    return buf.getvalue()


def test_read_csv_zip_only_jpcrp():
    """jpcrp の 2 行だけが辞書で返る"""
    rows = read_csv_zip(make_zip())
    assert len(rows) == 2
    assert rows[0] == {
        "element_id": "jppfs_cor:Inventories",
        "name": "棚卸資産",
        "context_id": "CurrentYearInstant",
        "relative_year": "当期末",
        "consolidated": "連結",
        "period": "時点",
        "unit_id": "JPY",
        "unit": "円",
        "value": "1000",
    }


def test_find_value():
    """要素 ID・相対年度・連結を指定すると値が返り、無ければ None"""
    rows = read_csv_zip(make_zip())
    found = find_value(rows, "jppfs_cor:Inventories", relative_year="当期末", consolidated="連結")
    assert found == "1000"
    assert find_value(rows, "jppfs_cor:Inventories", relative_year="前期末") == "900"
    assert find_value(rows, "jppfs_cor:Nothing") is None
    assert find_value(rows, "jppfs_cor:Inventories", consolidated="個別") is None
