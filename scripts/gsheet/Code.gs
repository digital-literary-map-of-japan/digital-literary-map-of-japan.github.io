/**
 * Digital Literary Map of Japan (DLM) — Google スプレッドシート連携スクリプト
 *
 * 使い方:
 *   1. スプレッドシートの上部メニュー「拡張機能」→「Apps Script」を開く
 *   2. このファイルの中身を貼り付けて保存する
 *   3. 左メニュー「プロジェクトの設定」→「スクリプト プロパティ」に次を追加する
 *      - プロパティ名: GITHUB_TOKEN
 *      - 値: GitHub Fine-grained PAT（Actions: Read and write のみ許可）
 *   4. スプレッドシートを再読み込みすると、上部に「DLM サイト管理」メニューが現れる
 */

const GITHUB_OWNER = 'digital-literary-map-of-japan';
const GITHUB_REPO = 'digital-literary-map-of-japan.github.io';
const WORKFLOW_FILE = 'sync-gsheet.yml';
const TARGET_BRANCH = 'main';
const PROTECTED_HEADERS = ['NID', 'ID', 'UUID'];

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('DLM サイト管理')
    .addItem('サイトに反映（確認用PRを作成） / Sync to site', 'triggerSiteSync')
    .addItem('反映状況を見る / View sync status', 'showStatusLinks')
    .addSeparator()
    .addItem('【管理者用】見出し行と ID 列に警告保護を設定', 'protectSystemColumns')
    .addToUi();
}

function triggerSiteSync() {
  const ui = SpreadsheetApp.getUi();
  const confirm = ui.alert(
    'サイトへ反映 / Sync to site',
    '現在のスプレッドシートの内容を GitHub へ取り込み、データチェックと確認用 PR を作成します。\n' +
      'よろしいですか？\n\n' +
      'This will import the spreadsheet to GitHub, run data checks, and open a review PR. Continue?',
    ui.ButtonSet.OK_CANCEL
  );

  if (confirm !== ui.Button.OK) return;

  const token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!token) {
    ui.alert(
      '設定が必要です / Setup required',
      'スクリプト プロパティに GITHUB_TOKEN が設定されていません。\n' +
        'Apps Script の「プロジェクトの設定」→「スクリプト プロパティ」に追加してください。',
      ui.ButtonSet.OK
    );
    return;
  }

  let actor = 'Google Sheets button';
  try {
    const email = Session.getActiveUser().getEmail();
    if (email) actor = `Google Sheets (${email})`;
  } catch (_) {
    // 権限設定によってはメールアドレスが取得できないため既定値のまま進める
  }

  const url =
    'https://api.github.com/repos/' +
    GITHUB_OWNER +
    '/' +
    GITHUB_REPO +
    '/actions/workflows/' +
    WORKFLOW_FILE +
    '/dispatches';

  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    payload: JSON.stringify({
      ref: TARGET_BRANCH,
      inputs: {
        triggered_by: actor,
      },
    }),
    muteHttpExceptions: true,
  });

  const code = res.getResponseCode();
  if (code === 204) {
    ui.alert(
      '受け付けました / Sync started',
      'GitHub 側でデータの取り込みとチェックを開始しました（1〜2分で完了します）。\n' +
        '変更がありチェックに通ると、確認用の Pull Request が自動で作成されます。\n\n' +
        'PR 一覧: https://github.com/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/pulls',
      ui.ButtonSet.OK
    );
  } else {
    ui.alert(
      'エラー / Error (HTTP ' + code + ')',
      'GitHub の起動に失敗しました。トークンの権限・期限を確認してください。\n\n' +
        res.getContentText().slice(0, 400),
      ui.ButtonSet.OK
    );
  }
}

function showStatusLinks() {
  const ui = SpreadsheetApp.getUi();
  ui.alert(
    '反映状況 / Sync status',
    '実行履歴 (GitHub Actions):\n' +
      'https://github.com/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/actions/workflows/' + WORKFLOW_FILE + '\n\n' +
      '確認待ちの変更 (Pull Requests):\n' +
      'https://github.com/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/pulls',
    ui.ButtonSet.OK
  );
}

/**
 * 全シートの1行目（見出し）と NID / ID / UUID 列に「編集時の警告」保護を設定する。
 * 既存の警告保護がある場合は重複を避けるため一度クリアしてから設定する。
 */
function protectSystemColumns() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let count = 0;

  ss.getSheets().forEach(function (sheet) {
    const maxCols = sheet.getLastColumn();
    const maxRows = Math.max(sheet.getMaxRows(), 2);
    if (maxCols === 0) return;

    // 同じ説明文の既存保護を削除して冪等にする
    sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE).forEach(function (p) {
      if (p.getDescription().indexOf('DLM自動保護:') === 0) {
        p.remove();
      }
    });

    // 1行目（見出し行）
    const headerProtection = sheet.getRange(1, 1, 1, maxCols).protect();
    headerProtection.setDescription('DLM自動保護: 見出し行');
    headerProtection.setWarningOnly(true);
    count++;

    // NID / ID / UUID 列
    const headers = sheet.getRange(1, 1, 1, maxCols).getValues()[0];
    headers.forEach(function (h, idx) {
      const name = String(h || '').trim();
      if (PROTECTED_HEADERS.indexOf(name) !== -1) {
        const colProtection = sheet.getRange(2, idx + 1, maxRows - 1, 1).protect();
        colProtection.setDescription('DLM自動保護: ' + name + ' 列');
        colProtection.setWarningOnly(true);
        count++;
      }
    });
  });

  ui.alert(
    '保護を設定しました',
    count + ' か所（各シートの見出し行と NID / ID / UUID 列）に編集時の警告を設定しました。',
    ui.ButtonSet.OK
  );
}
