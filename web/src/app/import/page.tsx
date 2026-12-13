import Link from "next/link";
import { ImportForms } from "./import-forms";

/** 保有の取り込み。SBI 証券の CSV か手入力で、既存の保有を登録する。 */
export default function ImportPage() {
  return (
    <main>
      <h1>保有の取り込み</h1>
      <p>
        <Link href="/">ホームへ</Link>
      </p>
      <ImportForms />
    </main>
  );
}
