import type { SupabaseClient } from "@supabase/supabase-js";
import { toJstDate } from "./holders";

/** 公開買付に関する書類の種別コードと表示名。 */
export const TOB_DOC_TYPES: Record<string, string> = {
  "240": "公開買付届出書",
  "250": "訂正公開買付届出書",
  "260": "公開買付撤回届出書",
  "270": "公開買付報告書",
  "290": "意見表明報告書",
};

const MAX_TOB = 10;

type Row = Record<string, unknown>;

/** 公開買付の書類 1 行（表示用）。 */
export type TobDocView = {
  docId: string;
  submittedDate: string;
  docTypeLabel: string;
  filerName: string;
  description: string;
  withdrawn: boolean;
  url: string;
};

function str(v: unknown): string {
  return typeof v === "string" && v !== "" ? v : "-";
}

/** 公開買付の書類だけを残し、submitted_at の新しい順に最大 10 件を表示用に整える。 */
export function buildTobViews(rows: Row[]): TobDocView[] {
  return rows
    .map((r, i) => ({
      r,
      i,
      t: typeof r.submitted_at === "string" ? Date.parse(r.submitted_at) : Number.NaN,
    }))
    .filter(({ r }) => typeof r.doc_type_code === "string" && r.doc_type_code in TOB_DOC_TYPES)
    .sort((a, b) => {
      const ta = Number.isNaN(a.t) ? -Infinity : a.t;
      const tb = Number.isNaN(b.t) ? -Infinity : b.t;
      return tb - ta || a.i - b.i;
    })
    .slice(0, MAX_TOB)
    .map(({ r }) => {
      const docId = String(r.doc_id);
      return {
        docId,
        submittedDate: toJstDate(r.submitted_at),
        docTypeLabel: TOB_DOC_TYPES[String(r.doc_type_code)],
        filerName: str(r.filer_name),
        description: str(r.doc_description),
        withdrawn: r.withdrawal_status === "1",
        url: `https://disclosure2.edinet-fsa.go.jp/WZEK0040.aspx?S1=${encodeURIComponent(docId)}`,
      };
    });
}

/** 銘柄の公開買付の書類を新しい順に最大 10 件読む。失敗したときは空。 */
export async function loadTobDocs(supabase: SupabaseClient, code: string): Promise<TobDocView[]> {
  const { data, error } = await supabase
    .from("edinet_documents")
    .select("*")
    .eq("code", code)
    .in("doc_type_code", Object.keys(TOB_DOC_TYPES))
    .order("submitted_at", { ascending: false })
    .limit(MAX_TOB);
  if (error || !data) return [];
  return buildTobViews(data as Row[]);
}
