# jp-smallcap-review

日本の小型株（時価総額 100 億円未満）を対象に、発掘・スクリーニング・分析・仮説と計画の記録・振り返りを行う個人用サービスです。購入は判断支援までで、自動発注は行いません。

## 仕様書

- [日本株 観察・検証サービス 仕様書（ドラフト）](https://claude.ai/artifact/QNK5F9qKaWEeqdnXeuZSLX)

## 構成（予定）

| ディレクトリ | 内容 | 技術 |
| --- | --- | --- |
| `batch/` | 日次バッチ（データ取り込み、指標計算、スクリーニング、予測の答え合わせ、通知判定） | Python、GitHub Actions |
| `web/` | 操作用の Web アプリ（発掘、条件チューニング、分析、仮説・計画、振り返り） | Next.js、Vercel |
| `android/` | 閲覧と通知用の Android アプリ | Kotlin、Jetpack Compose、FCM |
| `supabase/` | DB のテーブル定義とアクセス制御 | Supabase（PostgreSQL） |

## データソース

- J-Quants API（開発中は Free、本番は Light）
- EDINET API（有利子負債・棚卸資産・大株主・大量保有報告書）

## 開発の進め方

人間は issue の受け入れ条件を書くだけで、実装、レビュー、マージは AI と GitHub Actions が行います。

- AI への指示書: [CLAUDE.md](CLAUDE.md)
- 守りのルール: [docs/rules/guardrails.md](docs/rules/guardrails.md)
- 設定手順: [docs/setup.md](docs/setup.md)
- 開発ログ: [docs/dev-log/](docs/dev-log/)

## 秘密情報の扱い

API キーやトークンはリポジトリに入れず、GitHub Actions の Secrets と Vercel の環境変数に保存します。
