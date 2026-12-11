import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { logout } from "./actions";

/** ホーム（M3 の土台）。保有や候補の表示は後続の issue で足す。 */
export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return (
    <main>
      <h1>ホーム</h1>
      <p>ログイン中: {user?.email}</p>
      <p>
        <Link href="/tuning">チューニング</Link>
      </p>
      <form action={logout}>
        <button type="submit">ログアウト</button>
      </form>
    </main>
  );
}
