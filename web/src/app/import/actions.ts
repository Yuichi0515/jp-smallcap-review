"use server";

import { revalidatePath } from "next/cache";
import { buildPreview, saveImport, toHolding, type ImportRow } from "@/lib/portfolio/import";
import { mergeHoldings, parseSbiHoldings, type MergedHolding } from "@/lib/portfolio/sbi-csv";
import { createClient } from "@/lib/supabase/server";

export type ImportFormState = {
  error: string | null;
  /** 確認の表 */
  rows: ImportRow[] | null;
  overLimit: boolean;
  /** 保存の結果 */
  done: { saved: number; skipped: ImportRow[] } | null;
};

const MAX_BYTES = 1024 * 1024;

function fail(error: string): ImportFormState {
  return { error, rows: null, overLimit: false, done: null };
}

async function preview(holdings: MergedHolding[]): Promise<ImportFormState> {
  try {
    const p = await buildPreview(await createClient(), holdings);
    return { error: null, rows: p.rows, overLimit: p.overLimit, done: null };
  } catch {
    return fail("確認できませんでした。時間をおいてもう一度試してください");
  }
}

/** CSV を読んで確認の表を返す。保存はしない。 */
export async function previewCsv(
  _prev: ImportFormState,
  formData: FormData,
): Promise<ImportFormState> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("CSV ファイルを選んでください");
  if (file.size > MAX_BYTES) return fail("ファイルが大きすぎます（1MB まで）");
  let holdings: MergedHolding[];
  try {
    holdings = mergeHoldings(parseSbiHoldings(await file.arrayBuffer()));
  } catch (e) {
    return fail(e instanceof Error ? e.message : "CSV を読めませんでした");
  }
  return preview(holdings);
}

/** 手入力の 1 銘柄から確認の表を返す。 */
export async function previewManual(
  _prev: ImportFormState,
  formData: FormData,
): Promise<ImportFormState> {
  const h = toHolding({
    code: formData.get("code"),
    shares: formData.get("shares"),
    price: formData.get("price"),
  });
  if (!h.ok) return fail(h.error);
  return preview([h.value]);
}

/** 確認した内容を保存する。表の値はフォームから受け取り、サーバーで検証し直す。 */
export async function saveHoldings(
  _prev: ImportFormState,
  formData: FormData,
): Promise<ImportFormState> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(formData.get("rows") ?? ""));
  } catch {
    return fail("保存する内容を読めませんでした。もう一度確認してください");
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return fail("保存する銘柄がありません");
  const holdings: MergedHolding[] = [];
  for (const r of parsed as Record<string, unknown>[]) {
    const h = toHolding({
      code: r?.code,
      name: r?.name,
      shares: r?.shares,
      price: r?.acquisitionPrice,
    });
    if (!h.ok) return fail(h.error);
    holdings.push(h.value);
  }
  try {
    const r = await saveImport(await createClient(), holdings);
    if (!r.ok) return fail(r.error);
    revalidatePath("/");
    return {
      error: null,
      rows: null,
      overLimit: false,
      done: { saved: r.saved, skipped: r.skipped },
    };
  } catch {
    return fail("保存できませんでした。時間をおいてもう一度試してください");
  }
}
