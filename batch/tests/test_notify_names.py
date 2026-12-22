"""新規候補の通知に会社名を出すテスト（#254）。"""

from test_notify_run import DATE, _cand, make_db

from jpsc.notify import run
from jpsc.notify.rules import judge


def _cands(today, names=None):
    c = {"today": today, "previous": {"kiyohara": [], "endo": []}}
    if names is not None:
        c["names"] = names
    return c


def _new(cands):
    out = judge("2026-12-10", "default", [], {}, {}, cands)
    return next(n for n in out if n["type"] == "new_candidate")


def test_namesがあれば本文に会社名を出し_detailとタイトルとdedupe_keyは変わらない():
    n = _new(
        _cands(
            {"kiyohara": ["1001"], "endo": ["2005"]},
            {"1001": "テスト工業", "2005": "サンプル商事"},
        )
    )
    assert n["body"] == "清原流: テスト工業 / 遠藤流: サンプル商事"
    assert n["detail"] == {"kiyohara": ["1001"], "endo": ["2005"]}
    assert n["title"] == "新規候補 2 銘柄"
    assert n["dedupe_key"] == "new_candidate:2026-12-10"


def test_namesに無い銘柄はコードを出す():
    n = _new(_cands({"kiyohara": ["1001"], "endo": ["2005"]}, {"1001": "テスト工業"}))
    assert n["body"] == "清原流: テスト工業 / 遠藤流: 2005"


def test_namesが無ければ本文はコードのまま():
    n = _new(_cands({"kiyohara": ["1001"], "endo": ["2005"]}))
    assert n["body"] == "清原流: 1001 / 遠藤流: 2005"


def test_新しい候補が21銘柄以上なら先頭20銘柄と_ほかN銘柄_だけを本文に出す():
    codes = [f"{1000 + i}" for i in range(25)]
    n = _new(_cands({"kiyohara": codes, "endo": []}))
    assert n["body"] == "清原流: " + ", ".join(codes[:20]) + " ほか 5 銘柄"
    assert n["detail"]["kiyohara"] == codes


def test_新しい候補が20銘柄ちょうどなら_ほか_を付けない():
    codes = [f"{1000 + i}" for i in range(20)]
    n = _new(_cands({"kiyohara": codes, "endo": []}))
    assert n["body"] == "清原流: " + ", ".join(codes)


def test_stocksの会社名が本文に入って保存される():
    """stocks に 1234 テスト工業があり、清原流の新しい候補になった日、本文が会社名になる。"""
    db = make_db()
    db.tables["plans"] = []
    db.tables["candidates"] = [_cand("2026-08-07", "9999", "endo"), _cand(DATE, "1234", "kiyohara")]
    run.run(db, DATE)
    saved = [n for n in db.tables["notifications"] if n["type"] == "new_candidate"]
    assert [n["body"] for n in saved] == ["清原流: テスト工業"]
    assert saved[0]["detail"] == {"kiyohara": ["1234"], "endo": []}


def test_会社名は200件ずつに分けて読む():
    db = make_db()
    codes = [f"{i:04d}" for i in range(450)]
    db.tables["stocks"] = [{"code": c, "name": f"社{c}"} for c in codes]
    assert run.load_names(db, codes) == {c: f"社{c}" for c in codes}
