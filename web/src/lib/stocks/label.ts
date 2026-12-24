/** 一覧に出す銘柄の呼び名。会社名があれば会社名、null や空文字ならコードを返す。 */
export function stockLabel(name: string | null | undefined, code: string): string {
  const trimmed = name?.trim();
  return trimmed ? trimmed : code;
}
