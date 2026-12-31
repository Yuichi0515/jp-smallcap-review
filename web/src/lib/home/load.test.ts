import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { buildHoldingRows, loadHome, loadHypothesisPlan } from "./load";

type Res = { data?: unknown; error?: unknown; count?: number | null };

/** from(table) ごとに、順番に返す結果を決めるだけの偽の Supabase。 */
function fakeSupabase(results: Record<string, Res[]>) {
  const client = {
    from(table: string) {
      const result = results[table].shift()!;
      const q: Record<string, unknown> = {
        then: (res: (v: unknown) => unknown) => Promise.resolve(result).then(res),
      };
      for (const op of ["select", "eq", "in", "order", "limit"]) q[op] = () => q;
      return q;
    },
  };
  return client as unknown as SupabaseClient;
}

describe("buildHoldingRows", () => {
  it("最新の終値と損切りラインから、損切り・目標までの距離を出す", () => {
    const rows = buildHoldingRows(
      [{ code: "1111", amount: 40000 }],
      [{ code: "1111", entry_price: 1000, stop_loss_pct: 20, target_price: 1300 }],
      [
        { code: "1111", close: 820 },
        { code: "1111", close: 900 },
      ],
    );
    expect(rows[0].close).toBe(820);
    expect(rows[0].stop).toBe(800);
    expect(rows[0].distance?.nearStop).toBe(true);
    expect(rows[0].distance?.stopBroken).toBe(false);
  });

  it("損切りを割れたら stopBroken、目標に届いたら targetReached", () => {
    const rows = buildHoldingRows(
      [
        { code: "1111", amount: 1 },
        { code: "2222", amount: 1 },
      ],
      [
        { code: "1111", entry_price: 1000, stop_loss_pct: 20, target_price: null },
        { code: "2222", entry_price: 1000, stop_loss_pct: 20, target_price: 1200 },
      ],
      [
        { code: "1111", close: 790 },
        { code: "2222", close: 1250 },
      ],
    );
    expect(rows[0].distance?.stopBroken).toBe(true);
    expect(rows[1].distance?.targetReached).toBe(true);
  });

  it("直近の終値を古い順にし、ひも付く仮説を付ける", () => {
    const [row] = buildHoldingRows(
      [{ code: "1111", amount: 1 }],
      [
        {
          code: "1111",
          entry_price: 1000,
          stop_loss_pct: 20,
          target_price: null,
          hypothesis_id: "h1",
          hypotheses: { body: "割安" },
        },
      ],
      [1030, 1020, 1010].map((close) => ({ code: "1111", close })),
    );
    expect(row.history).toEqual([1010, 1020, 1030]);
    expect(row.hypothesis).toEqual({ id: "h1", body: "割安" });
  });

  it("日足や想定エントリー価格が無ければ距離は null", () => {
    const rows = buildHoldingRows(
      [{ code: "1111", amount: 1 }],
      [{ code: "1111", entry_price: null, stop_loss_pct: null, target_price: null }],
      [],
    );
    expect(rows[0]).toMatchObject({ close: null, stop: null, distance: null });
    expect(rows[0].profit).toEqual({ qty: null, profitYen: null, profitRate: null });
  });

  it("取得単価・株数と、最新の終値で見た損益を出す", () => {
    const rows = buildHoldingRows(
      [{ code: "1111", amount: 40000 }],
      [{ code: "1111", entry_price: "1000", stop_loss_pct: 20, target_price: null }],
      [
        { code: "1111", close: 1150 },
        { code: "1111", close: 900 },
      ],
    );
    expect(rows[0].entry).toBe(1000);
    expect(rows[0].profit.qty).toBe(40);
    expect(rows[0].profit.profitYen).toBe(6000);
    expect(rows[0].profit.profitRate).toBeCloseTo(0.15, 6);
  });
});

describe("loadHome", () => {
  it("使っている額・保有数・今日の候補数を返す", async () => {
    const client = fakeSupabase({
      plans: [
        {
          data: [
            { code: "1111", budget_jpy: "30000" },
            { code: "2222", budget_jpy: 20000 },
          ],
          error: null,
        },
        {
          data: [
            { code: "1111", entry_price: 1000, stop_loss_pct: 20, target_price: null },
            { code: "2222", entry_price: 500, stop_loss_pct: 20, target_price: null },
          ],
          error: null,
        },
      ],
      adjusted_prices: [
        {
          data: [
            { code: "1111", close: 1100 },
            { code: "2222", close: 450 },
          ],
          error: null,
        },
      ],
      candidates: [
        { data: [{ run_date: "2026-12-11" }], error: null },
        {
          data: ["1111", "2222", "2222", "3333", "4444", "5555", "5555"].map((code) => ({ code })),
          error: null,
        },
      ],
    });
    const home = await loadHome(client);
    expect(home.used).toBe(50000);
    expect(home.holdingCount).toBe(2);
    expect(home.capital).toBe(200000);
    expect(home.maxPositions).toBe(5);
    expect(home.runDate).toBe("2026-12-11");
    // 同じ銘柄が複数の戦略に入っていても 1 件と数える（7 行 → 5 銘柄）
    expect(home.candidateCount).toBe(5);
    expect(home.holdings[1].close).toBe(450);
  });

  it("計画の stocks の会社名を holdings の name にする。無ければ null", async () => {
    const client = fakeSupabase({
      plans: [
        {
          data: [
            { code: "1111", budget_jpy: 1000 },
            { code: "2222", budget_jpy: 1000 },
          ],
          error: null,
        },
        {
          data: [
            {
              code: "1111",
              entry_price: 1000,
              stop_loss_pct: 20,
              target_price: null,
              stocks: { name: "テスト工業" },
            },
            { code: "2222", entry_price: 1000, stop_loss_pct: 20, target_price: null },
          ],
          error: null,
        },
      ],
      adjusted_prices: [{ data: [], error: null }],
      candidates: [{ data: [], error: null }],
    });
    const home = await loadHome(client);
    expect(home.holdings[0].name).toBe("テスト工業");
    expect(home.holdings[1].name).toBeNull();
  });

  it("保有も候補も無ければ 0 件", async () => {
    const client = fakeSupabase({
      plans: [{ data: [], error: null }],
      candidates: [{ data: [], error: null }],
    });
    const home = await loadHome(client);
    expect(home).toMatchObject({ used: 0, holdingCount: 0, runDate: null, candidateCount: 0 });
  });

  it("読み込みに失敗したら例外にする", async () => {
    const client = fakeSupabase({
      plans: [{ data: null, error: { message: "boom" } }],
      candidates: [{ data: [], error: null }],
    });
    await expect(loadHome(client)).rejects.toThrow("boom");
  });

  /** from() の呼ばれた順を記録し、指定した回の plans だけ門が開くまで待たせる偽物。 */
  function gatedSupabase(events: string[], gatedPlansCall: number, holdingCodes: string[]) {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let planCalls = 0;
    const client = {
      from(table: string) {
        events.push(`start:${table}`);
        const isGated = table === "plans" && ++planCalls === gatedPlansCall;
        const data =
          table === "plans" && planCalls === 1
            ? holdingCodes.map((code) => ({ code, budget_jpy: 1000 }))
            : [];
        const q: Record<string, unknown> = {
          then: (res: (v: unknown) => unknown) =>
            (isGated ? gate : Promise.resolve()).then(() => ({ data, error: null })).then(res),
        };
        for (const op of ["select", "eq", "in", "order", "limit"]) q[op] = () => q;
        return q;
      },
    };
    return { client: client as unknown as SupabaseClient, release };
  }

  it("保有の読み込みが終わる前に、候補の読み込みが始まる", async () => {
    const events: string[] = [];
    const { client, release } = gatedSupabase(events, 1, []);
    const p = loadHome(client);
    await new Promise((r) => setTimeout(r, 0));
    expect(events).toEqual(["start:plans", "start:candidates"]);
    release();
    await p;
  });

  it("保有の中の計画と日足は同時に読み始める", async () => {
    const events: string[] = [];
    const { client, release } = gatedSupabase(events, 2, ["1111"]);
    const p = loadHome(client);
    await new Promise((r) => setTimeout(r, 0));
    expect(events).toContain("start:adjusted_prices");
    release();
    await p;
  });
});

describe("loadHypothesisPlan", () => {
  const plan = (status: string, entry_price: number) => ({
    code: "1111",
    status,
    entry_price,
    stop_loss_pct: 20,
    target_price: null,
    budget_jpy: "20000",
  });

  it("保有中の計画を優先し、株数と損切りラインを出す", async () => {
    const client = fakeSupabase({
      plans: [{ data: [plan("planned", 500), plan("holding", 1000)], error: null }],
      adjusted_prices: [{ data: [{ code: "1111", close: 1100 }], error: null }],
    });
    const r = await loadHypothesisPlan(client, "h1");
    expect(r?.holding).toBe(true);
    expect(r?.row).toMatchObject({ entry: 1000, stop: 800, close: 1100, amount: 20000 });
    expect(r?.row.profit.qty).toBe(20);
  });

  it("計画が無ければ null", async () => {
    expect(await loadHypothesisPlan(fakeSupabase({ plans: [{ data: [], error: null }] }), "h1")).toBeNull();
  });
});
