import Link from "next/link";
import { loadRules } from "@/lib/settings/store";
import { createClient } from "@/lib/supabase/server";
import { SettingsForm } from "./settings-form";

/** 通知の設定。種類ごとのオンオフ、優先度、しきい値を変えて保存する。 */
export default async function SettingsPage() {
  const supabase = await createClient();
  const rules = await loadRules(supabase);
  return (
    <main>
      <h1>設定</h1>
      <p>
        <Link href="/">ホームへ</Link>
      </p>
      <h2>通知</h2>
      <SettingsForm rules={rules} />
    </main>
  );
}
