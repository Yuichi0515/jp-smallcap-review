import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { buildPreview, OVER_LIMIT_MESSAGE, saveImport, toHolding } from "./import";

type Result = { data: unknown; error: unknown };

/** 「テーブル」または「テーブル:insert」ごとに結果を返す偽の Supabase。insert の中身を記録する。 */
function fake(results: Record<string, Result>) {
  const inserts: [string, unknown][] = [];
  const client = {
    from(table: string) {
      let key = table;
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) =>
          Promise.resolve(results[key] ?? { data: [], error: null }).then(res),
      };
      for (const op of ["select", "eq", "in", "single"]) {
        q[op] = () => q;
      }
      q.insert = (row: unknown) => {
        inserts.push([table, row]);
        key = `${table}:insert`;
        return q;
      };
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, inserts };
}

const h = (code: string, shares = 100, price = 1000) => ({
  code,
  name: `銘柄${code}`,
  shares,
  acquisitionPrice: price,
});

const stocks = (...codes: string[]) => ({
  data: codes.map((code) => ({ code, name: `名${code}` })),
  error: null,
});

describe("buildPreview", () => {
  it("損切りライン（取得単価の −20%）と状態を出す。4 桁の証券コードは 5 桁の stocks に結びつく", async () => {
    const { client } = fake({ stocks: stocks("73710"), plans: { data: [], error: null } });
    const p = await buildPreview(client, [h("7371", 100, 700)]);
    expect(p.rows[0]).toMatchObject({ state: "new", stockCode: "73710", stopLoss: 560 });
    expect(p.overLimit).toBe(false);
  });
  it("stocks に無い銘柄は unknown で飛ばす", async () => {
    const { client } = fake({ stocks: stocks(), plans: { data: [], error: null } });
    const p = await buildPreview(client, [h("9999")]);
    expect(p.rows[0].state).toBe("unknown");
    expect(p.total).toBe(0);
  });
  it("すでに holding の計画がある銘柄は「holding」にして数えない", async () => {
    const { client } = fake({
      stocks: stocks("73710"),
      plans: { data: [{ code: "73710" }], error: null },
    });
    const p = await buildPreview(client, [h("7371")]);
    expect(p.rows[0].state).toBe("holding");
    expect(p.total).toBe(1);
  });
  it("保有が 5 銘柄を超えると overLimit", async () => {
    const codes = ["10010", "10020", "10030", "10040", "10050", "10060"];
    const { client } = fake({ stocks: stocks(...codes), plans: { data: [], error: null } });
    const p = await buildPreview(
      client,
      codes.map((c) => h(c)),
    );
    expect(p.total).toBe(6);
    expect(p.overLimit).toBe(true);
  });
  it("既存の保有と合わせて 5 銘柄を超えても overLimit", async () => {
    const { client } = fake({
      stocks: stocks("10010", "10020"),
      plans: {
        data: ["20010", "20020", "20030", "20040"].map((code) => ({ code })),
        error: null,
      },
    });
    const p = await buildPreview(client, [h("10010"), h("10020")]);
    expect(p.total).toBe(6);
    expect(p.overLimit).toBe(true);
  });
});

describe("saveImport", () => {
  it("hypotheses（既存保有・open）と plans（holding、取得単価、20%、取得単価 × 株数）を作る", async () => {
    const { client, inserts } = fake({
      stocks: stocks("73710"),
      plans: { data: [], error: null },
      "hypotheses:insert": { data: { id: "hid" }, error: null },
      "plans:insert": { data: null, error: null },
    });
    const r = await saveImport(client, [h("7371", 150, 700)]);
    expect(r).toEqual({ ok: true, saved: 1, skipped: [] });
    expect(inserts).toEqual([
      ["hypotheses", { code: "73710", body: "既存保有", status: "open" }],
      [
        "plans",
        {
          hypothesis_id: "hid",
          code: "73710",
          entry_price: 700,
          stop_loss_pct: 20,
          budget_jpy: 105000,
          status: "holding",
        },
      ],
    ]);
  });
  it("stocks に無い銘柄と保有中の銘柄は作らず、飛ばした一覧で返す", async () => {
    const { client, inserts } = fake({
      stocks: stocks("73710"),
      plans: { data: [{ code: "73710" }], error: null },
    });
    const r = await saveImport(client, [h("7371"), h("9999")]);
    expect(r).toMatchObject({ ok: true, saved: 0 });
    expect(r.ok && r.skipped.map((s) => s.state)).toEqual(["holding", "unknown"]);
    expect(inserts).toEqual([]);
  });
  it("上限を超えるときは保存せず、上限のメッセージを返す", async () => {
    const codes = ["10010", "10020", "10030", "10040", "10050", "10060"];
    const { client, inserts } = fake({ stocks: stocks(...codes), plans: { data: [], error: null } });
    const r = await saveImport(
      client,
      codes.map((c) => h(c)),
    );
    expect(r).toEqual({ ok: false, error: OVER_LIMIT_MESSAGE });
    expect(OVER_LIMIT_MESSAGE).toBe("同時保有の上限（5 銘柄）を超えます");
    expect(inserts).toEqual([]);
  });
  it("hypotheses の保存に失敗したら plans を作らず、エラーを返す", async () => {
    const { client, inserts } = fake({
      stocks: stocks("73710"),
      plans: { data: [], error: null },
      "hypotheses:insert": { data: null, error: { message: "boom" } },
    });
    const r = await saveImport(client, [h("7371")]);
    expect(r.ok).toBe(false);
    expect(inserts.map((i) => i[0])).toEqual(["hypotheses"]);
  });
});

describe("toHolding", () => {
  it("手入力の銘柄コード、株数、取得単価を検証する", () => {
    expect(toHolding({ code: " 7371 ", shares: "1,000", price: "700.5" })).toEqual({
      ok: true,
      value: { code: "7371", name: "", shares: 1000, acquisitionPrice: 700.5 },
    });
    expect(toHolding({ code: "", shares: "1", price: "1" }).ok).toBe(false);
    expect(toHolding({ code: "7371", shares: "0", price: "1" }).ok).toBe(false);
    expect(toHolding({ code: "7371", shares: "1", price: "abc" }).ok).toBe(false);
  });
});
