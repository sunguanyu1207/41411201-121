/**
 * 小日手帳記帳本 — Google Apps Script 後端 API
 *
 * 使用方式：
 * 1. 建立一份新的 Google 試算表
 * 2. 點選上方選單「擴充功能」>「Apps Script」
 * 3. 將此檔案內容完整貼上，取代原本的 Code.gs
 * 4. 修改下方的 ACCESS_TOKEN 為你自己的專屬通行碼
 * 5. 點選右上角「部署」>「新增部署作業」> 類型選「網頁應用程式」
 *    - 執行身分：我
 *    - 誰可以存取：所有人
 * 6. 複製產生的「網頁應用程式網址」，貼到記帳網頁的「設定」中即可使用！
 */

// ====== 請在這裡設定你的專屬通行碼（建議改成只有你知道的英文數字組合） ======
const ACCESS_TOKEN = 'techo-2026-secret';

const SHEET_NAMES = {
  TRANSACTIONS: '明細',
  BUDGETS: '預算設定',
  RECURRING: '固定收支',
  SHORTCUTS: '常用快捷',
  META: '系統設定',
};

/**
 * 打開試算表時建立自訂選單，方便手動初始化分頁
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('📒 小日手帳記帳')
    .addItem('初始化所有工作表與範例格式', 'setupSheets')
    .addToUi();
}

/**
 * 初始化 4 個主要分頁與標題樣式（可重複執行，不會覆蓋已有資料）
 */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  ensureSheet_(
    ss,
    SHEET_NAMES.TRANSACTIONS,
    ['ID', '日期', '類型', '分類', '支付方式', '項目備註', '金額', '建立時間', '更新時間'],
    '#F3E3D3',
    [130, 110, 75, 95, 105, 220, 100, 165, 165]
  );

  ensureSheet_(
    ss,
    SHEET_NAMES.BUDGETS,
    ['分類', '每月預算'],
    '#DCE8DC',
    [150, 130],
    [['總預算', 25000]]
  );

  ensureSheet_(
    ss,
    SHEET_NAMES.RECURRING,
    ['ID', '名稱', '類型', '分類', '支付方式', '金額', '每月幾號', '啟用', '最後入帳月份'],
    '#F5DFDF',
    [130, 160, 75, 95, 105, 100, 90, 70, 120]
  );

  ensureSheet_(
    ss,
    SHEET_NAMES.SHORTCUTS,
    ['ID', '名稱', '類型', '分類', '支付方式', '金額', '圖示'],
    '#F7ECD2',
    [130, 160, 75, 95, 105, 100, 70]
  );

  ensureSheet_(
    ss,
    SHEET_NAMES.META,
    ['鍵', '值'],
    '#E8E3F2',
    [160, 260],
    [['currency', 'NT$']]
  );
}

function ensureSheet_(ss, name, headers, headerColor, widths, defaultRows) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    const headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange
      .setBackground(headerColor)
      .setFontWeight('bold')
      .setFontColor('#4A3B32')
      .setHorizontalAlignment('center');
    sheet.setFrozenRows(1);

    if (widths && widths.length === headers.length) {
      widths.forEach((w, idx) => sheet.setColumnWidth(idx + 1, w));
    }

    if (defaultRows && defaultRows.length > 0) {
      defaultRows.forEach((row) => sheet.appendRow(row));
    }
  }
  return sheet;
}

/**
 * 驗證通行碼
 */
function verifyToken_(token) {
  const propToken = PropertiesService.getScriptProperties().getProperty('ACCESS_TOKEN');
  const expected = propToken || ACCESS_TOKEN;
  return String(token || '') === String(expected);
}

/**
 * 回傳 JSON 格式回應
 */
function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * GET 請求：讀取資料或測試連線
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    if (!verifyToken_(params.token)) {
      return jsonResponse_({ ok: false, error: '通行碼錯誤，請檢查設定。' });
    }

    setupSheets();
    const action = params.action || 'getAll';

    if (action === 'ping') {
      return jsonResponse_({
        ok: true,
        message: '連線成功！Google 試算表已就緒。',
        spreadsheetName: SpreadsheetApp.getActiveSpreadsheet().getName(),
      });
    }

    if (action === 'getAll') {
      return jsonResponse_({
        ok: true,
        data: readAllData_(),
      });
    }

    return jsonResponse_({ ok: false, error: '不支援的 GET 操作：' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message || String(err) });
  }
}

/**
 * POST 請求：新增 / 編輯 / 刪除明細，或同步預算、固定收支、快捷鍵
 * 注意：前端請以 Content-Type: text/plain;charset=utf-8 送出 JSON 字串，避免 CORS preflight
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(raw);

    if (!verifyToken_(body.token)) {
      return jsonResponse_({ ok: false, error: '通行碼錯誤，請檢查設定。' });
    }

    setupSheets();
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const action = body.action;

    switch (action) {
      case 'addTransaction': {
        const tx = normalizeTx_(body.transaction);
        appendTx_(ss.getSheetByName(SHEET_NAMES.TRANSACTIONS), tx);
        return jsonResponse_({ ok: true, transaction: tx });
      }

      case 'addTransactions': {
        const sheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
        const list = (body.transactions || []).map((item) => normalizeTx_(item));
        list.forEach((tx) => appendTx_(sheet, tx));
        return jsonResponse_({ ok: true, transactions: list });
      }

      case 'updateTransaction': {
        const tx = normalizeTx_(body.transaction, true);
        const updated = updateRowById_(ss.getSheetByName(SHEET_NAMES.TRANSACTIONS), tx.id, [
          tx.id,
          tx.date,
          tx.type,
          tx.category,
          tx.payment,
          tx.note,
          tx.amount,
          tx.createdAt,
          tx.updatedAt,
        ]);
        if (!updated) {
          return jsonResponse_({ ok: false, error: '找不到這筆明細，可能已被刪除。' });
        }
        return jsonResponse_({ ok: true, transaction: tx });
      }

      case 'deleteTransaction': {
        const deleted = deleteRowById_(ss.getSheetByName(SHEET_NAMES.TRANSACTIONS), body.id);
        if (!deleted) {
          return jsonResponse_({ ok: false, error: '找不到這筆明細。' });
        }
        return jsonResponse_({ ok: true, id: body.id });
      }

      case 'saveBudgets': {
        replaceTable_(
          ss.getSheetByName(SHEET_NAMES.BUDGETS),
          (body.budgets || []).map((b) => [String(b.category || ''), Number(b.limit) || 0])
        );
        return jsonResponse_({ ok: true });
      }

      case 'saveRecurring': {
        replaceTable_(
          ss.getSheetByName(SHEET_NAMES.RECURRING),
          (body.recurring || []).map((r) => [
            String(r.id || ''),
            String(r.name || ''),
            String(r.type || 'expense'),
            String(r.category || ''),
            String(r.payment || ''),
            Number(r.amount) || 0,
            Number(r.dayOfMonth) || 1,
            r.enabled !== false ? 'TRUE' : 'FALSE',
            String(r.lastPostedMonth || ''),
          ])
        );
        return jsonResponse_({ ok: true });
      }

      case 'saveShortcuts': {
        replaceTable_(
          ss.getSheetByName(SHEET_NAMES.SHORTCUTS),
          (body.shortcuts || []).map((s) => [
            String(s.id || ''),
            String(s.name || ''),
            String(s.type || 'expense'),
            String(s.category || ''),
            String(s.payment || ''),
            Number(s.amount) || 0,
            String(s.icon || '✨'),
          ])
        );
        return jsonResponse_({ ok: true });
      }

      case 'saveMeta': {
        const meta = body.meta || {};
        const rows = Object.keys(meta).map((k) => [String(k), String(meta[k])]);
        replaceTable_(ss.getSheetByName(SHEET_NAMES.META), rows);
        return jsonResponse_({ ok: true });
      }

      default:
        return jsonResponse_({ ok: false, error: '不支援的 POST 操作：' + action });
    }
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message || String(err) });
  } finally {
    lock.releaseLock();
  }
}

function readAllData_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const txRows = readDataRows_(ss.getSheetByName(SHEET_NAMES.TRANSACTIONS));
  const transactions = txRows
    .filter((r) => r[0])
    .map((r) => ({
      id: String(r[0]),
      date: formatDateValue_(r[1]),
      type: String(r[2] || 'expense'),
      category: String(r[3] || '其他'),
      payment: String(r[4] || '現金'),
      note: String(r[5] || ''),
      amount: Number(r[6]) || 0,
      createdAt: String(r[7] || ''),
      updatedAt: String(r[8] || ''),
    }));

  const budgetRows = readDataRows_(ss.getSheetByName(SHEET_NAMES.BUDGETS));
  const budgets = budgetRows
    .filter((r) => r[0])
    .map((r) => ({
      category: String(r[0]),
      limit: Number(r[1]) || 0,
    }));

  const recurringRows = readDataRows_(ss.getSheetByName(SHEET_NAMES.RECURRING));
  const recurring = recurringRows
    .filter((r) => r[0])
    .map((r) => ({
      id: String(r[0]),
      name: String(r[1] || ''),
      type: String(r[2] || 'expense'),
      category: String(r[3] || '其他'),
      payment: String(r[4] || '銀行轉帳'),
      amount: Number(r[5]) || 0,
      dayOfMonth: Number(r[6]) || 1,
      enabled: String(r[7]).toUpperCase() !== 'FALSE',
      lastPostedMonth: String(r[8] || ''),
    }));

  const shortcutRows = readDataRows_(ss.getSheetByName(SHEET_NAMES.SHORTCUTS));
  const shortcuts = shortcutRows
    .filter((r) => r[0])
    .map((r) => ({
      id: String(r[0]),
      name: String(r[1] || ''),
      type: String(r[2] || 'expense'),
      category: String(r[3] || '餐飲'),
      payment: String(r[4] || '現金'),
      amount: Number(r[5]) || 0,
      icon: String(r[6] || '✨'),
    }));

  const metaRows = readDataRows_(ss.getSheetByName(SHEET_NAMES.META));
  const meta = {};
  metaRows.forEach((r) => {
    if (r[0]) meta[String(r[0])] = String(r[1] || '');
  });

  return { transactions, budgets, recurring, shortcuts, meta };
}

function readDataRows_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];
  return sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getValues();
}

function normalizeTx_(raw, isUpdate) {
  const now = new Date().toISOString();
  return {
    id: String(raw.id || ('tx_' + Date.now() + '_' + Math.floor(Math.random() * 1000))),
    date: formatDateValue_(raw.date) || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'),
    type: raw.type === 'income' ? 'income' : 'expense',
    category: String(raw.category || '其他'),
    payment: String(raw.payment || '現金'),
    note: String(raw.note || ''),
    amount: Math.abs(Number(raw.amount) || 0),
    createdAt: raw.createdAt ? String(raw.createdAt) : now,
    updatedAt: isUpdate ? now : (raw.updatedAt ? String(raw.updatedAt) : now),
  };
}

function appendTx_(sheet, tx) {
  sheet.appendRow([
    tx.id,
    tx.date,
    tx.type,
    tx.category,
    tx.payment,
    tx.note,
    tx.amount,
    tx.createdAt,
    tx.updatedAt,
  ]);
  const lastRow = sheet.getLastRow();
  sheet.getRange(lastRow, 2).setNumberFormat('@');
  sheet.getRange(lastRow, 7).setNumberFormat('#,##0.##');
}

function updateRowById_(sheet, id, newRowValues) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return false;
  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      const targetRow = i + 2;
      sheet.getRange(targetRow, 1, 1, newRowValues.length).setValues([newRowValues]);
      sheet.getRange(targetRow, 2).setNumberFormat('@');
      sheet.getRange(targetRow, 7).setNumberFormat('#,##0.##');
      return true;
    }
  }
  return false;
}

function deleteRowById_(sheet, id) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return false;
  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      sheet.deleteRow(i + 2);
      return true;
    }
  }
  return false;
}

function replaceTable_(sheet, rows) {
  const lastRow = sheet.getLastRow();
  const cols = sheet.getLastColumn();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, cols).clearContent();
  }
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
  }
}

function formatDateValue_(val) {
  if (!val) return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val)) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  const parsed = new Date(str);
  if (!isNaN(parsed)) {
    return Utilities.formatDate(parsed, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return str;
}
