# 守りのルール

人間がコードをレビューしない分、次の項目は仕組みで止めます。このファイルは保護対象で、AI は変更できません（変更する PR はゆっちさんの承認が必要です）。

## 1. マージの条件（CI の必須項目）

AI の PR は、次のチェックがすべて緑のときだけ、`ai-merge.yml` が自動でマージします。

| チェック名 | 内容 | ワークフロー |
| --- | --- | --- |
| `batch` | Lint（ruff）と単体テスト（pytest） | ci.yml |
| `android` | Android アプリの Lint、単体テスト、ビルド（android/ が無いあいだは飛ばして成功） | ci.yml |
| `gitleaks` | 秘密情報の混入チェック | ci.yml |
| `security-scan` | セキュリティスキャン（Bandit） | ci.yml |
| `rls-test` | Supabase のアクセス制御（RLS）のテスト | ci.yml |
| `guard` | 保護ファイルと差分の上限のチェック | guard.yml |
| `ai-review` | レビュー役の AI の承認 | ai-review.yml |

`guard` は CI の完了をきっかけに main の版で動き、結果を PR に付けます（公開リポジトリでは `pull_request_target` が既定で制限されるため、`workflow_run` を使っています）。

VRT（画面の見た目の差分）は M3、Maestro（Android の動作確認）は M5 の画面がそろってから追加します。

CodeQL は非公開リポジトリでは有料（GitHub Code Security）のため、代わりに Bandit を使います。

## 2. 保護ファイル

次のファイルを変更する PR は、ゆっちさんが承認するまで `guard` が赤になり、マージされません。人間がボタンを押すのはこの場合だけです。

承認の方法は 2 つです。他の人が作った PR は、ゆっちさんが Approve します。AI が作った PR はゆっちさんの名義で作られることがあり、GitHub は作成者本人の Approve を認めないため、その場合はラベル `human-approved` を付けます。ラベルは、最新のコミットより後に、ゆっちさんが付けたものだけが有効です（外すと無効）。

- `.github/`（CI、ワークフロー、ガードの設定）
- `docs/rules/`（このルール）
- `scripts/guard/`、`scripts/run-rls-tests.sh`
- `batch/tests/expected/`、`web/tests/expected/`、`android/tests/expected/`（お金に関わる計算の期待値）

Claude を呼ぶワークフロー（`ai-*.yml`）を変更する PR では、仕組みの都合で `ai-review` が動かず赤になります。中身を確認したうえで、ゆっちさんが管理者としてマージします。

`supabase/tests/`（RLS のテスト）は、新しいテストの追加だけ AI に任せ、既存のテストの変更と削除は承認が必要です。

保護対象の一覧は `.github/ai-guard.json` にあります。

## 3. お金に関わる計算

損切りライン、指標の計算、保有上限 5 銘柄などのテストの期待値は、人間が `tests/expected/` に書きます。AI はこの期待値を変えず、期待値に合うように実装を直します。

## 4. 差分の上限

1 つの PR の変更は 400 行まで（追加と削除の合計。`docs/dev-log/`、ロックファイル、Gradle ラッパー（`android/gradlew` など）は除く）。超えたら issue を分けます。

## 5. 作らないもの

- 自動発注の機能は作らず、証券会社の発注 API に接続しない。
- 鍵やトークンをリポジトリに置かない。

## 6. 自己修復の上限

CI の失敗、レビューの指摘、日次バッチの失敗は自動で issue に戻り、実装役が直します。同じ issue の実装役の実行は 4 回まで（最初の実装 1 回と自己修復 3 回）です。超えたら `needs-human` ラベルを付け、ゆっちさんに通知して止めます。

## 7. 自動マージのスイッチ

リポジトリ変数 `AI_AUTO_MERGE` が `true` のときだけ自動マージを有効にします。

## 8. 無料プランでの限界

無料プランの非公開リポジトリでは main の保護ルールが使えないため、「必須チェックが緑のときだけマージする」のは `ai-merge.yml` の約束事で、GitHub の仕組みとしては強制されません。AI の指示で main への直接の書き込みは禁止していますが、仕組みでは止められません。GitHub Pro にすると、保護ルールで強制できます（docs/setup.md の 4-2）。
