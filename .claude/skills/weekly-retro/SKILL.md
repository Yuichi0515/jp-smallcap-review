---
name: weekly-retro
description: 毎週、AI 開発の issue・PR・失敗・自己修復を振り返り、開発ログに記録して、CLAUDE.md とスキルを改善する PR を出す。
---

# 週次の振り返りスキル

## 集める

過去 7 日間について、`gh` で次を集める。

- 閉じた issue と、マージされた PR（`gh pr list --state merged --search "merged:>=YYYY-MM-DD"`）
- 失敗した実行（`gh run list --status failure --created ">=YYYY-MM-DD"`）
- `ai-auto` ラベル（自動起票）と `needs-human` ラベルの issue
- 自己修復の回数（issue の「実装役の実行」コメントの数）

## 記録する

1. マージされた issue ごとに `docs/dev-log/issue-<番号>.md` の「結果」を埋める。仮説が当たったか、確かめられないなら何が足りないか。
2. `docs/dev-log/weekly/YYYY-Www.md` に週のまとめを書く。
   - 数字: 起票、マージ、自己修復、人間の介入（needs-human）の件数
   - うまくいったこと、詰まったこと、同じ失敗の繰り返し
   - 次の週に試すこと（1〜3 個）

## 改善する

- 同じ種類の失敗が 2 回以上あれば、防ぐための指示を `CLAUDE.md` の「知見」か、該当するスキル（`.claude/skills/`）に足す。
- 守りのルール（`docs/rules/`、`.github/`）は変えない。変えたほうが良いと思ったら、週のまとめに「人間への提案」として書く。
- 変更は 1 本の PR にまとめる。ブランチは `ai/retro-YYYY-Www`、タイトルは「週次の振り返り YYYY-Www」。
- 対象期間に何も無ければ、PR は出さずに終える。
