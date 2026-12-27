"""合流戦略の日次保存（#315）のテスト。Supabase は test_screening_save の偽物を使う。"""

from test_screening_save import DATE, FakeQuery, FakeSupabase, _tables, cands

from jpsc.screening import run


def _merged_cond(params=None, active=True):
    return {
        "id": "cm",
        "user_id": "u1",
        "strategy": "merged",
        "is_active": active,
        "params": params or {},
    }


def _with_merged(params=None, hot=True):
    tables = _tables(hot)
    tables["screening_conditions"].append(_merged_cond(params))
    return tables


def merged_rows(db):
    return {r["code"]: r for r in cands(db) if r["strategy"] == "merged"}


def test_合流の有効な条件があれば候補をmergedで保存する():
    """条件: 合流の候補を strategy = 'merged'、condition_id 付きで、スコア、順位、reasons も入れて保存する。"""
    db = FakeSupabase(_with_merged())
    assert run.run(db, DATE) == 0
    by = merged_rows(db)
    assert set(by) == {"A", "B", "C"}  # ユニバースは合流の条件の 300 億円未満で判定する
    assert {r["condition_id"] for r in by.values()} == {"cm"}
    assert sorted(r["rank"] for r in by.values()) == [1, 2, 3]
    assert all(r["score"] is not None and r["reasons"] for r in by.values())
    assert by["B"]["score"] < by["A"]["score"]  # 過熱の減点


def test_合流の条件が無ければ飛ばして正常終了し条件も作らない(capsys):
    """条件: 有効な合流の条件が無いときは何もせず「合流: 有効な条件がないため飛ばします」と出す。"""
    db = FakeSupabase(_tables())
    assert run.run(db, DATE) == 0
    assert "合流: 有効な条件がないため飛ばします" in capsys.readouterr().out
    assert merged_rows(db) == {}
    assert [c["strategy"] for c in db.tables["screening_conditions"]] == ["kiyohara", "endo"]


def test_無効な合流の条件は使わない(capsys):
    """条件: is_active = false の合流の条件では保存しない。"""
    tables = _tables()
    tables["screening_conditions"].append(_merged_cond(active=False))
    db = FakeSupabase(tables)
    run.run(db, DATE)
    assert merged_rows(db) == {}
    assert "合流: 有効な条件がないため飛ばします" in capsys.readouterr().out


def test_合流が失敗しても清原流と遠藤流は保存され終了コードは0(monkeypatch, capsys):
    """条件: 合流のどこで失敗しても、清原流と遠藤流の保存と終了コードに影響せず、例外の種類だけを標準エラーに出す。"""

    def boom(*_a, **_k):
        raise RuntimeError("秘密の中身")

    monkeypatch.setattr("jpsc.screening.merged.screen_merged", boom)
    db = FakeSupabase(_with_merged())
    assert run.run(db, DATE) == 0
    cap = capsys.readouterr()
    assert "RuntimeError" in cap.err and "秘密の中身" not in cap.err
    assert {r["strategy"] for r in cands(db)} == {"kiyohara", "endo"}
    assert "候補（kiyohara）: 2 件" in cap.out


def test_合流の属性の読み込みで失敗しても終了コードは0(monkeypatch, capsys):
    """条件: 属性を読む段階で失敗しても、清原流と遠藤流は今までどおり保存される。"""

    def boom(*_a, **_k):
        raise ConnectionError("切断")

    monkeypatch.setattr("jpsc.screening.merged_attrs.MergedAttrs", boom)
    db = FakeSupabase(_with_merged())
    assert run.run(db, DATE) == 0
    assert "ConnectionError" in capsys.readouterr().err
    assert len(cands(db)) == 3


def test_合流のユニバースと日足の本数は合流の条件で数える():
    """条件: 日足の本数もその条件で数える。合流の min_price_days を上げると全銘柄が外れる。"""
    db = FakeSupabase(_with_merged({"universe": {"min_price_days": 200}}))
    run.run(db, DATE)
    assert merged_rows(db) == {}
    db = FakeSupabase(_with_merged({"universe": {"max_market_cap": 10_000_000_000}}))
    run.run(db, DATE)
    assert set(merged_rows(db)) == {"A", "B"}


def test_合流のために指標と銘柄と終値を読み直さない():
    """条件: すでに読んだ metrics_daily、stocks、終値（その日の daily_prices）は読み直さない。"""
    reads = []

    class Spy(FakeSupabase):
        def table(self, name):
            reads.append(name)
            return FakeQuery(self, name)

    db = Spy(_with_merged())
    run.run(db, DATE)
    assert reads.count("metrics_daily") == 1
    assert reads.count("stocks") == 1


def test_合流も2回実行しても重複せず外れた銘柄の行は消える():
    """条件: 同じ日に 2 回実行しても行は増えず、外れた銘柄の行は消える。"""
    db = FakeSupabase(_with_merged())
    run.run(db, DATE)
    run.run(db, DATE)
    assert len([r for r in cands(db) if r["strategy"] == "merged"]) == 3
    cond = db.tables["screening_conditions"][-1]
    cond["params"] = {"merged": {"conditions": {"overheated": {"mode": "required"}}}}
    run.run(db, DATE)
    assert set(merged_rows(db)) == {"A", "C"}
