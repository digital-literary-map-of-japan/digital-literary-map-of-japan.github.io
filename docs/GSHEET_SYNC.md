# Google スプレッドシート連携ガイド

Drupal CMS の代わりに **Google スプレッドシート** を編集場所とし、GitHub Actions 経由で `public/downloads/dlm-dataset.xlsx` へ安全に取り込む仕組みのセットアップ・運用手順です。

## 全体の流れ

1. 先生方・アルバイトの方はブラウザで Google スプレッドシートを編集する（GitHub アカウント不要）。
2. 毎日 04:00 JST に自動で（またはスプレッドシート上部の「サイトに反映」ボタンで即座に）GitHub Actions がスプレッドシートを取得する。
3. セルの中身に差分がある場合のみ、`npm run prebuild` とデータチェック（`npm test` 37項目）を実行する。
4. チェックに通ると、変更箇所のサマリー付きで **確認用 Pull Request** が自動作成される。
5. 管理者が PR を確認して **Merge pull request** を押すと、`pages-deploy.yml` が走って公開される。

---

## 初期設定（管理者・初回のみ）

### 1. 現在の Excel を Google スプレッドシートに載せる

1. Google ドライブを開き、現在の `public/downloads/dlm-dataset.xlsx` をアップロードする。
2. アップロードしたファイルを Google スプレッドシートで開き、上部メニュー「ファイル」→「**Google スプレッドシートとして保存**」を実行する（変換前の `.xlsx` ファイルは混乱を避けるため削除してよい）。
3. ブラウザの URL `https://docs.google.com/spreadsheets/d/<ここがシートID>/edit` から **シート ID** を控える。

### 2. 共有設定を行う（閲覧はリンク共有・編集はメンバーのみ）

1. 右上の「共有」を押す。
2. 「一般的なアクセス」を **「リンクを知っている全員」→「閲覧者」** にする（GitHub Actions が鍵なしで読み取るため）。
3. 「アクセスできるユーザー」に、編集に関わる先生方・アルバイトの Google アカウントを **「編集者」** として追加する。

### 3. GitHub リポジトリに変数を登録する

1. GitHub リポジトリの **Settings → Secrets and variables → Actions → Variables** タブを開く。
2. 「New repository variable」を押し、次を追加する。
   - Name: `GSHEET_ID`
   - Value: 手順 1 で控えたシート ID
3. 確認として **Actions → Sync dataset from Google Sheets → Run workflow** を実行する。
   - 初回（未編集）で「変更はありませんでした」と出て正常終了すれば連携完了。

### 4. （任意）スプレッドシートに「サイトに反映」ボタンと保護を足す

定期同期（毎日 04:00 JST）だけでも動きますが、すぐ反映したい場合や誤編集防止の警告を入れたい場合は次を設定します。

1. GitHub で Fine-grained Personal Access Token を 1 つ発行する（対象リポジトリを `digital-literary-map-of-japan.github.io` に限定し、権限は **Actions: Read and write** のみ）。
2. スプレッドシートの「拡張機能 → Apps Script」を開き、`scripts/gsheet/Code.gs` の内容を貼り付けて保存する。
3. Apps Script の左メニュー「プロジェクトの設定 → スクリプト プロパティ」に `GITHUB_TOKEN` として手順 1 のトークンを登録する。
4. スプレッドシートを再読み込みすると「**DLM サイト管理**」メニューが出る。
5. 初回のみ「**【管理者用】見出し行と ID 列に警告保護を設定**」を実行すると、全9シートの1行目と `NID` / `ID` / `UUID` 列に編集時の確認警告が付く。

---

## 普段の運用

### 編集する人（先生方・アルバイト）

1. Google スプレッドシートを開き、直したい箇所を編集する（自動保存）。
2. 急ぎでなければそのまま閉じる（翌朝自動で取り込まれる）。すぐ反映したいときは上部メニュー「DLM サイト管理 → サイトに反映」を押す。
3. 見出し行や `NID` / `ID` 列は変えない（新規行を追加するときの ID の付け方は管理者に確認）。

### 管理者（中村）

1. Pull Request の通知が来たら、PR 本文の「変更の概要・主な変更箇所」を確認する（データチェック 37 項目はすでに通過済み）。
2. 問題なければ **Merge pull request** を押す。
3. （今後自動化予定）さくら本番・dlm.ldas.jp への反映もあわせて行う。

---

## 手元で試すコマンド

```bash
# スプレッドシートとの差分だけを確認（ローカルの Excel は書き換えない）
GSHEET_ID=<シートID> npm run sync:gsheet -- --dry-run

# ローカルにダウンロードした Excel ファイルと差分比較する
npm run sync:gsheet -- --from-file /path/to/downloaded.xlsx --dry-run
```

## 将来「確認待ち PR」から「自動公開」へ切り替えるには

運用が安定して確認待ち PR が不要になったら、`.github/workflows/sync-gsheet.yml` の最後のステップを「PR 作成」から「`main` ブランチへ直接コミット＆プッシュ」に変えるだけで、チェック通過後にそのまま自動公開されるようになります。
