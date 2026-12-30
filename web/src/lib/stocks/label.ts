/** 一覧に出す銘柄の呼び名。会社名があれば会社名（全角の英数字は半角にする）、null や空文字ならコードを返す。 */
export function stockLabel(name: string | null | undefined, code: string): string {
  const trimmed = name?.normalize("NFKC").trim();
  return trimmed ? trimmed : code;
}
