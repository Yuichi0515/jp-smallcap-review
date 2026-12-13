// SBI 証券の保有一覧 CSV（Shift_JIS）から、株式の保有を取り出す。

export type SbiHolding = {
  code: string;
  name: string;
  shares: number;
  acquisitionPrice: number;
  /** 預り区分（例: 株式（特定預り）） */
  account: string;
};

export type MergedHolding = {
  code: string;
  name: string;
  shares: number;
  acquisitionPrice: number;
};

const CODE_COL = "銘柄コード";
const REQUIRED_COLS = [CODE_COL, "銘柄名称", "保有株数", "取得単価"] as const;

/** 1 行を CSV として分ける。`"…"` の中のカンマと `""` に対応する。 */
function splitLine(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      cells.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells.map((c) => c.trim());
}

function toNumber(raw: string, label: string, code: string): number {
  const n = Number(raw.replace(/,/g, ""));
  if (raw === "" || !Number.isFinite(n)) {
    throw new Error(`${code} の ${label} が数値ではありません`);
  }
  return n;
}

/** デコード済みの文字列から株式の保有を読む。 */
export function parseSbiHoldingsText(text: string): SbiHolding[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (lines.every((l) => l.trim() === "")) {
    throw new Error("CSV が空です");
  }

  const holdings: SbiHolding[] = [];
  let section = "";
  let cols: Record<string, number> | null = null;

  for (const line of lines) {
    if (line.trim() === "") {
      cols = null;
      continue;
    }
    const cells = splitLine(line);

    if (cols) {
      // 明細行
      const code = cells[cols[CODE_COL]] ?? "";
      if (code === "") continue;
      holdings.push({
        code,
        name: (cells[cols["銘柄名称"]] ?? "").normalize("NFKC"),
        shares: toNumber(cells[cols["保有株数"]] ?? "", "保有株数", code),
        acquisitionPrice: toNumber(cells[cols["取得単価"]] ?? "", "取得単価", code),
        account: section,
      });
      continue;
    }

    if (cells[0] === CODE_COL) {
      const index: Record<string, number> = {};
      cells.forEach((c, i) => {
        index[c] = i;
      });
      const missing = REQUIRED_COLS.filter((c) => !(c in index));
      if (missing.length > 0) {
        throw new Error(`株式の明細の列が足りません: ${missing.join("、")}`);
      }
      cols = index;
      continue;
    }

    // 1 列だけの行は見出し（合計の見出しは区分として使わない）
    if (cells.length === 1 && !cells[0].endsWith("合計")) {
      section = cells[0];
    }
  }

  if (holdings.length === 0) {
    throw new Error("株式の保有が見つかりません");
  }
  return holdings;
}

/** CSV のバイト列（Shift_JIS）から株式の保有を読む。 */
export function parseSbiHoldings(buffer: ArrayBuffer): SbiHolding[] {
  const text = new TextDecoder("shift_jis").decode(buffer);
  return parseSbiHoldingsText(text);
}

/** 同じ銘柄コードを 1 件にまとめる。取得単価は株数の加重平均（小数 2 桁）。 */
export function mergeHoldings(holdings: SbiHolding[]): MergedHolding[] {
  const map = new Map<string, { name: string; shares: number; cost: number }>();
  for (const h of holdings) {
    const cur = map.get(h.code) ?? { name: h.name, shares: 0, cost: 0 };
    cur.shares += h.shares;
    cur.cost += h.shares * h.acquisitionPrice;
    map.set(h.code, cur);
  }
  return [...map.entries()].map(([code, v]) => ({
    code,
    name: v.name,
    shares: v.shares,
    acquisitionPrice: v.shares === 0 ? 0 : Math.round((v.cost / v.shares) * 100) / 100,
  }));
}
