import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { HypothesisForm } from "./hypothesis-form";

/** 仮説の作成。存在しない（または指定のない）銘柄コードは 404。 */
export default async function NewHypothesisPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const raw = (await searchParams).code;
  const code = typeof raw === "string" ? raw.trim() : "";
  if (!code) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("stocks")
    .select("code, name")
    .eq("code", code)
    .limit(1);
  if (error) throw new Error(`銘柄を読めませんでした: ${error.message}`);
  const stock = (data as { code: string; name: string }[] | null)?.[0];
  if (!stock) notFound();

  return (
    <main>
      <h1>
        仮説を立てる: {stock.name}（{stock.code}）
      </h1>
      <HypothesisForm code={stock.code} />
    </main>
  );
}
