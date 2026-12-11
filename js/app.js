import {
  CURRENCY_OPTIONS,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  PAYMENT_METHODS,
  createDemoData,
  formatLocalDate,
  getMonthKey,
} from './config.js';
import {
  gasGet,
  gasPost,
  isGasConfigured,
  loadCachedData,
  loadPendingQueue,
  loadSettings,
  saveCachedData,
  savePendingQueue,
  saveSettings,
} from './api.js';
import {
  renderCategoryDonut,
  renderDailyBars,
  renderMonthlyTrend,
} from './charts.js';

const state = {
  settings: loadSettings(),
  data: null,
  pendingQueue: loadPendingQueue(),
  currentMonth: getMonthKey(formatLocalDate(new Date())),
  entryType: 'expense',
  selectedCategory: DEFAULT_EXPENSE_CATEGORIES[0].name,
  selectedPayment: PAYMENT_METHODS[0],
  activeRightTab: 'ledger',
  activeMobileTab: 'entry',
  isSyncing: false,
  budgetEditing: false,
};

// ====== 小工具函式 ======
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function currency() {
  return state.settings.currency || 'NT$';
}

function fmtMoney(n) {
  const num = Math.round(Number(n) || 0);
  return `${currency()} ${num.toLocaleString('zh-TW')}`;
}

function getCategoryList(type) {
  return type === 'income' ? DEFAULT_INCOME_CATEGORIES : DEFAULT_EXPENSE_CATEGORIES;
}

function getCategoryMeta(type, name) {
  const list = getCategoryList(type);
  return list.find((c) => c.name === name) || { name, icon: type === 'income' ? '🍀' : '📎', color: '#998A7C', bg: '#F2EEE8' };
}

function formatMonthTitle(monthKey) {
  const [y, m] = monthKey.split('-');
  return `${y}年 ${Number(m)}月`;
}

function shiftMonth(monthKey, delta) {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y, m - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

function daysInMonth(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

function weekdayLabel(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const names = ['日', '一', '二', '三', '四', '五', '六'];
  return `${m}/${d} (${names[dt.getDay()]})`;
}

let toastTimer = null;
function showToast(msg, duration = 2600) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
}

function uid(prefix = 'id') {
  return `${prefix}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
}

// ====== 初始化與資料同步 ======
async function init() {
  const cached = loadCachedData();
  state.data = cached || createDemoData();
  if (!cached) {
    saveCachedData(state.data);
  }

  $('#entry-date').value = formatLocalDate(new Date());
  $('#toggle-onetap').checked = Boolean(state.settings.oneTapShortcut);
  fillSettingsForm();
  bindEvents();
  renderAll();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  if (isGasConfigured(state.settings)) {
    await syncWithSheet({ silent: true });
  }
}

function fillSettingsForm() {
  $('#setting-gas-url').value = state.settings.gasUrl || '';
  $('#setting-token').value = state.settings.token || '';
  $('#setting-currency').value = CURRENCY_OPTIONS.includes(state.settings.currency)
    ? state.settings.currency
    : 'NT$';
}

function updateConnectionStatus() {
  const pill = $('#connection-status-pill');
  const pendingCount = state.pendingQueue.length;
  pill.classList.remove('is-connected', 'is-pending');

  if (!isGasConfigured(state.settings)) {
    pill.textContent = '體驗模式・資料暫存於本機（到設定連線 Google 試算表）';
  } else if (pendingCount > 0) {
    pill.classList.add('is-pending');
    pill.textContent = `離線待同步 ${pendingCount} 筆・按右上角同步至試算表`;
  } else {
    pill.classList.add('is-connected');
    pill.textContent = '已連線 Google 試算表・雙向同步中';
  }

  const syncIcon = $('#sync-icon');
  syncIcon.classList.toggle('is-spinning', state.isSyncing);
  $('#sync-btn-label').textContent = state.isSyncing ? '同步中' : pendingCount > 0 ? `同步(${pendingCount})` : '同步';
}

async function dispatchMutation(payload, successToast) {
  saveCachedData(state.data);
  renderAll();

  if (!isGasConfigured(state.settings)) {
    if (successToast) showToast(`${successToast}（本機暫存）`);
    return;
  }

  try {
    await gasPost(state.settings, payload);
    if (successToast) showToast(`${successToast}・已寫入試算表`);
  } catch (err) {
    state.pendingQueue.push(payload);
    savePendingQueue(state.pendingQueue);
    updateConnectionStatus();
    showToast(`已暫存本機，稍後自動同步（${err.message}）`, 3400);
  }
}

async function syncWithSheet({ silent = false } = {}) {
  if (!isGasConfigured(state.settings)) {
    if (!silent) showToast('請先到「設定連線」填入 Apps Script 網址');
    return;
  }
  if (state.isSyncing) return;

  state.isSyncing = true;
  updateConnectionStatus();

  try {
    // 先把離線佇列送完
    while (state.pendingQueue.length > 0) {
      const next = state.pendingQueue[0];
      await gasPost(state.settings, next);
      state.pendingQueue.shift();
      savePendingQueue(state.pendingQueue);
    }

    const res = await gasGet(state.settings, 'getAll');
    if (res && res.data) {
      state.data = {
        transactions: Array.isArray(res.data.transactions) ? res.data.transactions : [],
        budgets: Array.isArray(res.data.budgets) && res.data.budgets.length > 0 ? res.data.budgets : [],
        recurring: Array.isArray(res.data.recurring) ? res.data.recurring : [],
        shortcuts: Array.isArray(res.data.shortcuts) ? res.data.shortcuts : [],
        meta: res.data.meta || {},
      };
      if (state.data.meta.currency && CURRENCY_OPTIONS.includes(state.data.meta.currency)) {
        state.settings.currency = state.data.meta.currency;
        saveSettings(state.settings);
        fillSettingsForm();
      }
      saveCachedData(state.data);
      if (!silent) showToast('已與 Google 試算表完成同步 ✓');
    }
  } catch (err) {
    if (!silent) showToast(`同步失敗：${err.message}`, 3600);
  } finally {
    state.isSyncing = false;
    renderAll();
  }
}

// ====== 畫面切換 ======
function switchMobileTab(tab) {
  state.activeMobileTab = tab;
  $$('.mnav-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.mobileTab === tab));
  if (tab !== 'entry') {
    state.activeRightTab = tab;
    $$('.dtab-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === tab));
  }
  applyPanelVisibility();
}

function switchDesktopTab(tab) {
  state.activeRightTab = tab;
  state.activeMobileTab = tab;
  $$('.dtab-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === tab));
  $$('.mnav-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.mobileTab === tab));
  applyPanelVisibility();
}

function applyPanelVisibility() {
  const isDesktop = window.matchMedia('(min-width: 960px)').matches;
  $$('.view-panel').forEach((panel) => {
    const view = panel.dataset.view;
    if (isDesktop) {
      panel.classList.toggle('is-active', view === 'entry' || view === state.activeRightTab);
    } else {
      panel.classList.toggle('is-active', view === state.activeMobileTab);
    }
  });
}

// ====== 主渲染 ======
function renderAll() {
  updateConnectionStatus();
  applyPanelVisibility();
  renderRecurringBanner();
  renderEntrySection();
  renderLedgerSection();
  renderStatsSection();
  renderPlanSection();
}

// ====== 1. 固定收支待入帳提醒 ======
function getDueRecurringItems() {
  const today = new Date();
  const curMonth = getMonthKey(formatLocalDate(today));
  const todayDay = today.getDate();

  return (state.data.recurring || []).filter(
    (r) => r.enabled && r.lastPostedMonth !== curMonth && Number(r.dayOfMonth || 1) <= todayDay
  );
}

function renderRecurringBanner() {
  const banner = $('#recurring-banner');
  const due = getDueRecurringItems();
  if (due.length === 0) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
    return;
  }

  const preview = due
    .slice(0, 2)
    .map((r) => `${r.name} ${fmtMoney(r.amount)}`)
    .join('、');
  const extra = due.length > 2 ? ` 等共 ${due.length} 筆` : '';

  banner.classList.remove('hidden');
  banner.innerHTML = `
    <div class="recurring-alert-text">
      <span>📌</span>
      <span>本月有 <strong>${due.length}</strong> 筆固定收支待入帳：${esc(preview)}${esc(extra)}</span>
    </div>
    <div class="recurring-alert-actions">
      <button type="button" class="pill-btn accent-soft-btn" id="btn-post-all-due">一鍵入帳</button>
      <button type="button" class="pill-btn soft-btn" id="btn-goto-plan">查看設定</button>
    </div>
  `;

  $('#btn-post-all-due').addEventListener('click', () => postRecurringItems(due));
  $('#btn-goto-plan').addEventListener('click', () => {
    switchDesktopTab('plan');
    switchMobileTab('plan');
  });
}

async function postRecurringItems(items) {
  if (!items || items.length === 0) return;
  const today = new Date();
  const curMonth = getMonthKey(formatLocalDate(today));
  const maxDay = daysInMonth(curMonth);
  const nowIso = new Date().toISOString();

  const newTxs = items.map((r) => {
    const day = String(Math.min(Number(r.dayOfMonth) || 1, maxDay)).padStart(2, '0');
    return {
      id: uid('tx'),
      date: `${curMonth}-${day}`,
      type: r.type === 'income' ? 'income' : 'expense',
      category: r.category,
      payment: r.payment || '銀行轉帳',
      note: `[固定] ${r.name}`,
      amount: Number(r.amount) || 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  });

  state.data.transactions.unshift(...newTxs);
  const postedIds = new Set(items.map((i) => i.id));
  state.data.recurring = state.data.recurring.map((r) =>
    postedIds.has(r.id) ? { ...r, lastPostedMonth: curMonth } : r
  );

  saveCachedData(state.data);
  renderAll();

  if (!isGasConfigured(state.settings)) {
    showToast(`已入帳 ${newTxs.length} 筆固定收支（本機暫存）`);
    return;
  }

  try {
    await gasPost(state.settings, { action: 'addTransactions', transactions: newTxs });
    await gasPost(state.settings, { action: 'saveRecurring', recurring: state.data.recurring });
    showToast(`已入帳 ${newTxs.length} 筆固定收支並同步試算表 ✓`);
  } catch (err) {
    state.pendingQueue.push({ action: 'addTransactions', transactions: newTxs });
    state.pendingQueue.push({ action: 'saveRecurring', recurring: state.data.recurring });
    savePendingQueue(state.pendingQueue);
    updateConnectionStatus();
    showToast(`已暫存本機，稍後自動同步（${err.message}）`);
  }
}

// ====== 2. 記一筆區塊 ======
function renderEntrySection() {
  $('#entry-currency').textContent = currency();

  $$('.type-pill').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.entryType === state.entryType);
  });

  // 快捷鍵列
  const scWrap = $('#entry-shortcuts');
  const shortcuts = state.data.shortcuts || [];
  if (shortcuts.length === 0) {
    scWrap.innerHTML = `<span class="mini-label">尚未建立快捷鍵，可在「預算・固定」新增</span>`;
  } else {
    scWrap.innerHTML = shortcuts
      .map(
        (s) => `
      <button type="button" class="shortcut-chip" data-sc-id="${esc(s.id)}">
        <span>${esc(s.icon || '✨')}</span>
        <span>${esc(s.name)}</span>
        <strong>${esc(currency())}${Number(s.amount || 0)}</strong>
      </button>`
      )
      .join('');

    scWrap.querySelectorAll('.shortcut-chip').forEach((btn) => {
      btn.addEventListener('click', () => handleShortcutClick(btn.dataset.scId));
    });
  }

  // 分類格
  const cats = getCategoryList(state.entryType);
  if (!cats.some((c) => c.name === state.selectedCategory)) {
    state.selectedCategory = cats[0].name;
  }
  $('#entry-categories').innerHTML = cats
    .map(
      (c) => `
    <button
      type="button"
      class="cat-btn ${state.selectedCategory === c.name ? 'is-active' : ''}"
      data-cat="${esc(c.name)}"
      style="--cat-color:${esc(c.color)};--cat-bg:${esc(c.bg)}"
    >
      <span class="cat-icon">${esc(c.icon)}</span>
      <span class="cat-name">${esc(c.name)}</span>
    </button>`
    )
    .join('');

  $$('#entry-categories .cat-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedCategory = btn.dataset.cat;
      renderEntrySection();
    });
  });

  // 支付方式
  $('#entry-payments').innerHTML = PAYMENT_METHODS.map(
    (pm) => `
    <button type="button" class="pay-chip ${state.selectedPayment === pm ? 'is-active' : ''}" data-pm="${esc(pm)}">
      ${esc(pm)}
    </button>`
  ).join('');

  $$('#entry-payments .pay-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedPayment = btn.dataset.pm;
      renderEntrySection();
    });
  });

  // 分類預算即時提示
  const hint = $('#entry-budget-hint');
  hint.className = 'budget-inline-hint';
  if (state.entryType === 'expense') {
    const budgetObj = (state.data.budgets || []).find((b) => b.category === state.selectedCategory);
    if (budgetObj && budgetObj.limit > 0) {
      const monthKey = getMonthKey($('#entry-date').value || formatLocalDate(new Date()));
      const spent = (state.data.transactions || [])
        .filter((t) => t.type === 'expense' && getMonthKey(t.date) === monthKey && t.category === state.selectedCategory)
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);
      const remain = budgetObj.limit - spent;
      const pct = Math.round((spent / budgetObj.limit) * 100);
      if (remain < 0) {
        hint.classList.add('is-over');
        hint.textContent = `本月已超支 ${fmtMoney(Math.abs(remain))}`;
      } else {
        if (pct >= 80) hint.classList.add('is-warn');
        hint.textContent = `本月已用 ${pct}%・剩 ${fmtMoney(remain)}`;
      }
    } else {
      hint.textContent = '';
    }
  } else {
    hint.textContent = '記錄每一筆收入與獎金';
  }
}

async function handleShortcutClick(scId) {
  const sc = (state.data.shortcuts || []).find((s) => s.id === scId);
  if (!sc) return;

  state.entryType = sc.type === 'income' ? 'income' : 'expense';
  state.selectedCategory = sc.category;
  state.selectedPayment = sc.payment || PAYMENT_METHODS[0];
  $('#entry-amount').value = sc.amount;
  $('#entry-note').value = sc.name;
  if (!$('#entry-date').value) {
    $('#entry-date').value = formatLocalDate(new Date());
  }
  renderEntrySection();

  if (state.settings.oneTapShortcut) {
    await submitNewTransaction();
  } else {
    showToast(`已帶入「${sc.name}」，確認後按寫入手帳`);
  }
}

async function submitNewTransaction() {
  const amount = Number($('#entry-amount').value);
  if (!amount || amount <= 0) {
    showToast('請輸入大於 0 的金額');
    $('#entry-amount').focus();
    return;
  }

  const date = $('#entry-date').value || formatLocalDate(new Date());
  const note = $('#entry-note').value.trim();
  const nowIso = new Date().toISOString();

  const tx = {
    id: uid('tx'),
    date,
    type: state.entryType,
    category: state.selectedCategory,
    payment: state.selectedPayment,
    note,
    amount,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  state.data.transactions.unshift(tx);
  state.currentMonth = getMonthKey(date);

  const shouldSaveShortcut = $('#entry-save-shortcut').checked;
  let newShortcutCreated = false;
  if (shouldSaveShortcut) {
    const meta = getCategoryMeta(state.entryType, state.selectedCategory);
    const sc = {
      id: uid('sc'),
      name: note || state.selectedCategory,
      type: state.entryType,
      category: state.selectedCategory,
      payment: state.selectedPayment,
      amount,
      icon: meta.icon,
    };
    state.data.shortcuts.push(sc);
    newShortcutCreated = true;
  }

  // 重置金額與備註，方便連續記帳
  $('#entry-amount').value = '';
  $('#entry-note').value = '';
  $('#entry-save-shortcut').checked = false;

  await dispatchMutation({ action: 'addTransaction', transaction: tx }, '記帳完成 ✓');
  if (newShortcutCreated) {
    await dispatchMutation({ action: 'saveShortcuts', shortcuts: state.data.shortcuts });
  }
}

// ====== 3. 明細帳本 ======
function getMonthTransactions(monthKey) {
  return (state.data.transactions || [])
    .filter((t) => getMonthKey(t.date) === monthKey)
    .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : (b.createdAt || '').localeCompare(a.createdAt || '')));
}

function renderLedgerSection() {
  $('#ledger-month-title').textContent = formatMonthTitle(state.currentMonth);
  const monthTxs = getMonthTransactions(state.currentMonth);

  const totalExp = monthTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
  const totalInc = monthTxs.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
  const net = totalInc - totalExp;

  $('#ledger-summary').innerHTML = `
    <div class="stamp-card">
      <div class="stamp-label">本月支出</div>
      <div class="stamp-val stamp-exp">${esc(fmtMoney(totalExp))}</div>
    </div>
    <div class="stamp-card">
      <div class="stamp-label">本月收入</div>
      <div class="stamp-val stamp-inc">${esc(fmtMoney(totalInc))}</div>
    </div>
    <div class="stamp-card">
      <div class="stamp-label">本月結餘</div>
      <div class="stamp-val stamp-net">${net >= 0 ? '' : '-'}${esc(fmtMoney(Math.abs(net)))}</div>
    </div>
  `;

  // 總預算進度條
  const totalBudget = (state.data.budgets || []).find((b) => b.category === '總預算');
  const budgetBox = $('#ledger-budget-bar');
  if (totalBudget && totalBudget.limit > 0) {
    const pct = Math.round((totalExp / totalBudget.limit) * 100);
    const barW = Math.min(100, pct);
    const statusCls = pct >= 100 ? 'is-over' : pct >= 80 ? 'is-warn' : '';
    const remain = totalBudget.limit - totalExp;
    const statusText = remain >= 0 ? `剩餘 ${fmtMoney(remain)}` : `超支 ${fmtMoney(Math.abs(remain))}！`;

    budgetBox.classList.remove('hidden');
    budgetBox.innerHTML = `
      <div class="budget-bar-head">
        <span>🌿 本月總預算進度（${pct}%）</span>
        <span>${esc(statusText)}</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill ${statusCls}" style="width:${barW}%"></div>
      </div>
    `;
  } else {
    budgetBox.classList.add('hidden');
  }

  // 同步分類篩選選單
  const catFilter = $('#ledger-cat-filter');
  const prevCat = catFilter.value || 'all';
  const allCatNames = Array.from(
    new Set([...DEFAULT_EXPENSE_CATEGORIES.map((c) => c.name), ...DEFAULT_INCOME_CATEGORIES.map((c) => c.name), ...monthTxs.map((t) => t.category)])
  );
  catFilter.innerHTML = `<option value="all">全部分類</option>` + allCatNames.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  catFilter.value = allCatNames.includes(prevCat) ? prevCat : 'all';

  // 篩選明細
  const keyword = $('#ledger-search').value.trim().toLowerCase();
  const typeFilter = $('#ledger-type-filter').value;
  const catVal = catFilter.value;

  const filtered = monthTxs.filter((t) => {
    if (typeFilter !== 'all' && t.type !== typeFilter) return false;
    if (catVal !== 'all' && t.category !== catVal) return false;
    if (keyword) {
      const hay = `${t.category} ${t.note} ${t.payment}`.toLowerCase();
      if (!hay.includes(keyword)) return false;
    }
    return true;
  });

  const listEl = $('#ledger-list');
  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <span class="empty-state-icon">📖</span>
        <p>${monthTxs.length === 0 ? '這個月還沒有記帳紀錄，從左邊開始寫下第一筆吧！' : '找不到符合條件的明細。'}</p>
      </div>
    `;
    return;
  }

  // 依日期分組
  const groups = new Map();
  filtered.forEach((tx) => {
    if (!groups.has(tx.date)) groups.set(tx.date, []);
    groups.get(tx.date).push(tx);
  });

  listEl.innerHTML = Array.from(groups.entries())
    .map(([date, rows]) => {
      const dayExp = rows.filter((r) => r.type === 'expense').reduce((s, r) => s + Number(r.amount || 0), 0);
      const dayInc = rows.filter((r) => r.type === 'income').reduce((s, r) => s + Number(r.amount || 0), 0);
      const dayParts = [];
      if (dayExp > 0) dayParts.push(`支 ${fmtMoney(dayExp)}`);
      if (dayInc > 0) dayParts.push(`收 ${fmtMoney(dayInc)}`);

      const rowsHtml = rows
        .map((tx) => {
          const meta = getCategoryMeta(tx.type, tx.category);
          const sign = tx.type === 'income' ? '+' : '-';
          return `
            <button type="button" class="tx-row" data-tx-id="${esc(tx.id)}">
              <div class="tx-left">
                <div class="tx-cat-badge" style="background:${esc(meta.bg)}">${esc(meta.icon)}</div>
                <div class="tx-meta">
                  <div class="tx-title">${esc(tx.note || tx.category)}</div>
                  <div class="tx-sub">${esc(tx.category)} · ${esc(tx.payment || '現金')}</div>
                </div>
              </div>
              <div class="tx-amount ${tx.type === 'income' ? 'is-income' : 'is-expense'}">
                ${sign}${esc(fmtMoney(tx.amount))}
              </div>
            </button>
          `;
        })
        .join('');

      return `
        <div class="day-group">
          <div class="day-group-head">
            <span>${esc(weekdayLabel(date))}</span>
            <span>${esc(dayParts.join(' · '))}</span>
          </div>
          ${rowsHtml}
        </div>
      `;
    })
    .join('');

  listEl.querySelectorAll('.tx-row').forEach((row) => {
    row.addEventListener('click', () => openEditTxModal(row.dataset.txId));
  });
}

// ====== 4. 統計圖表 ======
function renderStatsSection() {
  $('#stats-month-title').textContent = `${formatMonthTitle(state.currentMonth)} 統計`;
  const monthTxs = getMonthTransactions(state.currentMonth);
  const expTxs = monthTxs.filter((t) => t.type === 'expense');
  const totalExp = expTxs.reduce((s, t) => s + Number(t.amount || 0), 0);
  const totalInc = monthTxs.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);

  const totalDays = daysInMonth(state.currentMonth);
  const nowKey = getMonthKey(formatLocalDate(new Date()));
  const elapsedDays = state.currentMonth === nowKey ? Math.max(1, new Date().getDate()) : totalDays;
  const avgDaily = totalExp / elapsedDays;

  // 分類彙總
  const catMap = new Map();
  expTxs.forEach((t) => {
    catMap.set(t.category, (catMap.get(t.category) || 0) + Number(t.amount || 0));
  });
  const donutItems = Array.from(catMap.entries())
    .map(([category, amount]) => {
      const meta = getCategoryMeta('expense', category);
      return { category, amount, icon: meta.icon, color: meta.color };
    })
    .sort((a, b) => b.amount - a.amount);

  const topCat = donutItems[0];
  const saveRate = totalInc > 0 ? Math.round(((totalInc - totalExp) / totalInc) * 100) : null;

  $('#stats-kpis').innerHTML = `
    <div class="stamp-card">
      <div class="stamp-label">平均每日花費</div>
      <div class="stamp-val stamp-exp">${esc(fmtMoney(avgDaily))}</div>
    </div>
    <div class="stamp-card">
      <div class="stamp-label">最大支出分類</div>
      <div class="stamp-val">${topCat ? `${esc(topCat.icon)} ${esc(topCat.category)}` : '—'}</div>
    </div>
    <div class="stamp-card">
      <div class="stamp-label">本月儲蓄率</div>
      <div class="stamp-val stamp-inc">${saveRate === null ? '—' : `${saveRate}%`}</div>
    </div>
  `;

  // 1) 圓餅圖
  renderCategoryDonut($('#chart-donut'), donutItems, totalExp, currency());

  // 2) 每日花費長條圖
  const dayTotals = Array.from({ length: totalDays }, (_, i) => ({ day: i + 1, amount: 0 }));
  expTxs.forEach((t) => {
    const dayNum = Number(String(t.date).slice(8, 10));
    if (dayNum >= 1 && dayNum <= totalDays) {
      dayTotals[dayNum - 1].amount += Number(t.amount || 0);
    }
  });
  const totalBudget = (state.data.budgets || []).find((b) => b.category === '總預算');
  const dailyBudget = totalBudget && totalBudget.limit > 0 ? totalBudget.limit / totalDays : 0;
  renderDailyBars($('#chart-daily'), dayTotals, dailyBudget, currency());

  // 3) 近 6 個月趨勢
  const monthsData = [];
  for (let offset = -5; offset <= 0; offset++) {
    const mk = shiftMonth(state.currentMonth, offset);
    const txs = getMonthTransactions(mk);
    const income = txs.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
    const expense = txs.filter((t) => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
    monthsData.push({ monthKey: mk, income, expense });
  }
  renderMonthlyTrend($('#chart-trend'), monthsData, currency());
}

// ====== 5. 預算・固定收支・快捷鍵管理 ======
function renderPlanSection() {
  $('#plan-month-badge').textContent = state.currentMonth;
  const monthTxs = getMonthTransactions(state.currentMonth);
  const expTxs = monthTxs.filter((t) => t.type === 'expense');
  const totalExp = expTxs.reduce((s, t) => s + Number(t.amount || 0), 0);

  // 預算進度卡
  const budgets = state.data.budgets || [];
  const budgetListEl = $('#budget-progress-list');
  if (budgets.length === 0) {
    budgetListEl.innerHTML = `<div class="helper-text">尚未設定任何預算，點擊右上角「編輯預算」開始規劃。</div>`;
  } else {
    budgetListEl.innerHTML = budgets
      .filter((b) => Number(b.limit) > 0)
      .map((b) => {
        const spent =
          b.category === '總預算'
            ? totalExp
            : expTxs.filter((t) => t.category === b.category).reduce((s, t) => s + Number(t.amount || 0), 0);
        const pct = Math.round((spent / b.limit) * 100);
        const barW = Math.min(100, pct);
        const cls = pct >= 100 ? 'is-over' : pct >= 80 ? 'is-warn' : '';
        const meta = b.category === '總預算' ? { icon: '🌿' } : getCategoryMeta('expense', b.category);
        const remain = b.limit - spent;
        const tail = remain >= 0 ? `剩 ${fmtMoney(remain)}` : `超支 ${fmtMoney(Math.abs(remain))}`;

        return `
          <div class="budget-item-card">
            <div class="budget-bar-head">
              <span>${esc(meta.icon)} ${esc(b.category)}</span>
              <span>${esc(fmtMoney(spent))} / ${esc(fmtMoney(b.limit))}（${pct}% · ${esc(tail)}）</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill ${cls}" style="width:${barW}%"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // 預算編輯表單
  const editor = $('#budget-editor-form');
  if (!state.budgetEditing) {
    editor.classList.add('hidden');
  } else {
    editor.classList.remove('hidden');
    const getLim = (cat) => {
      const found = budgets.find((b) => b.category === cat);
      return found ? found.limit : 0;
    };
    const rows = ['總預算', ...DEFAULT_EXPENSE_CATEGORIES.map((c) => c.name)]
      .map(
        (cat) => `
      <div class="budget-edit-row">
        <label for="be_${esc(cat)}">${cat === '總預算' ? '🌿 總預算上限' : `${esc(getCategoryMeta('expense', cat).icon)} ${esc(cat)}`}</label>
        <input type="number" class="text-input budget-input" data-cat="${esc(cat)}" id="be_${esc(cat)}" min="0" step="100" value="${getLim(cat)}" />
      </div>`
      )
      .join('');
    editor.innerHTML = `
      ${rows}
      <div class="settings-btn-row">
        <button type="submit" class="primary-btn">儲存預算設定</button>
        <button type="button" class="pill-btn soft-btn" id="btn-cancel-budget-edit">取消</button>
      </div>
    `;
    $('#btn-cancel-budget-edit').addEventListener('click', () => {
      state.budgetEditing = false;
      renderPlanSection();
    });
  }

  // 固定收支清單
  const curMonth = getMonthKey(formatLocalDate(new Date()));
  const recListEl = $('#recurring-list');
  const recs = state.data.recurring || [];
  if (recs.length === 0) {
    recListEl.innerHTML = `<div class="helper-text">還沒有固定收支，點「+ 新增固定項目」設定房租或訂閱。</div>`;
  } else {
    recListEl.innerHTML = recs
      .map((r) => {
        const meta = getCategoryMeta(r.type, r.category);
        const posted = r.lastPostedMonth === curMonth;
        return `
          <div class="planner-row-card">
            <div class="planner-row-info">
              <span class="tx-cat-badge" style="background:${esc(meta.bg)}">${esc(meta.icon)}</span>
              <div>
                <div class="tx-title">${esc(r.name)} · ${r.type === 'income' ? '+' : '-'}${esc(fmtMoney(r.amount))}</div>
                <div class="tx-sub">每月 ${r.dayOfMonth} 日 · ${esc(r.category)} · ${posted ? '✅ 本月已入帳' : '⏳ 本月待入帳'}</div>
              </div>
            </div>
            <div class="planner-row-actions">
              ${!posted ? `<button type="button" class="pill-btn accent-soft-btn" data-post-rec="${esc(r.id)}">入帳</button>` : ''}
              <button type="button" class="pill-btn soft-btn" data-edit-rec="${esc(r.id)}">編輯</button>
              <button type="button" class="pill-btn danger-soft-btn" data-del-rec="${esc(r.id)}">刪除</button>
            </div>
          </div>
        `;
      })
      .join('');

    recListEl.querySelectorAll('[data-post-rec]').forEach((b) =>
      b.addEventListener('click', () => {
        const item = recs.find((x) => x.id === b.dataset.postRec);
        if (item) postRecurringItems([item]);
      })
    );
    recListEl.querySelectorAll('[data-edit-rec]').forEach((b) =>
      b.addEventListener('click', () => openRecurringModal(b.dataset.editRec))
    );
    recListEl.querySelectorAll('[data-del-rec]').forEach((b) =>
      b.addEventListener('click', () => deleteRecurring(b.dataset.delRec))
    );
  }

  // 快捷鍵管理清單
  const scManageEl = $('#shortcut-manage-list');
  const shortcuts = state.data.shortcuts || [];
  if (shortcuts.length === 0) {
    scManageEl.innerHTML = `<div class="helper-text">還沒有快捷鍵，可在記帳時勾選「順便存成常用快捷鍵」或在此新增。</div>`;
  } else {
    scManageEl.innerHTML = shortcuts
      .map(
        (s) => `
      <div class="planner-row-card">
        <div class="planner-row-info">
          <span class="tx-cat-badge" style="background:#FAF1E4">${esc(s.icon || '✨')}</span>
          <div>
            <div class="tx-title">${esc(s.name)} · ${esc(fmtMoney(s.amount))}</div>
            <div class="tx-sub">${s.type === 'income' ? '收入' : '支出'} · ${esc(s.category)} · ${esc(s.payment)}</div>
          </div>
        </div>
        <div class="planner-row-actions">
          <button type="button" class="pill-btn soft-btn" data-edit-sc="${esc(s.id)}">編輯</button>
          <button type="button" class="pill-btn danger-soft-btn" data-del-sc="${esc(s.id)}">刪除</button>
        </div>
      </div>`
      )
      .join('');

    scManageEl.querySelectorAll('[data-edit-sc]').forEach((b) =>
      b.addEventListener('click', () => openShortcutModal(b.dataset.editSc))
    );
    scManageEl.querySelectorAll('[data-del-sc]').forEach((b) =>
      b.addEventListener('click', () => deleteShortcut(b.dataset.delSc))
    );
  }
}

// ====== Modal 輔助 ======
function fillSelectOptions(selectEl, list, value) {
  selectEl.innerHTML = list.map((item) => `<option value="${esc(item)}">${esc(item)}</option>`).join('');
  if (value && list.includes(value)) selectEl.value = value;
}

function openModal(id) {
  $(`#${id}`).classList.remove('hidden');
}

function closeModal(id) {
  $(`#${id}`).classList.add('hidden');
}

function openEditTxModal(txId) {
  const tx = (state.data.transactions || []).find((t) => t.id === txId);
  if (!tx) return;

  $('#edit-tx-id').value = tx.id;
  $('#edit-tx-type').value = tx.type;
  $('#edit-tx-date').value = tx.date;
  $('#edit-tx-amount').value = tx.amount;
  $('#edit-tx-note').value = tx.note || '';

  const catNames = getCategoryList(tx.type).map((c) => c.name);
  if (!catNames.includes(tx.category)) catNames.push(tx.category);
  fillSelectOptions($('#edit-tx-category'), catNames, tx.category);
  fillSelectOptions($('#edit-tx-payment'), PAYMENT_METHODS, tx.payment || PAYMENT_METHODS[0]);

  openModal('tx-modal');
}

function openRecurringModal(recId = null) {
  const item = recId ? (state.data.recurring || []).find((r) => r.id === recId) : null;
  $('#rec-modal-title').textContent = item ? '編輯固定收支' : '新增固定收支';
  $('#rec-id').value = item ? item.id : '';
  $('#rec-name').value = item ? item.name : '';
  const type = item ? item.type : 'expense';
  $('#rec-type').value = type;
  $('#rec-day').value = item ? item.dayOfMonth : 1;
  $('#rec-amount').value = item ? item.amount : '';

  const catNames = getCategoryList(type).map((c) => c.name);
  fillSelectOptions($('#rec-category'), catNames, item ? item.category : catNames[0]);
  fillSelectOptions($('#rec-payment'), PAYMENT_METHODS, item ? item.payment : '銀行轉帳');
  openModal('rec-modal');
}

async function deleteRecurring(id) {
  state.data.recurring = (state.data.recurring || []).filter((r) => r.id !== id);
  await dispatchMutation({ action: 'saveRecurring', recurring: state.data.recurring }, '已刪除固定項目');
}

function openShortcutModal(scId = null) {
  const item = scId ? (state.data.shortcuts || []).find((s) => s.id === scId) : null;
  $('#sc-modal-title').textContent = item ? '編輯常用快捷鍵' : '新增常用快捷鍵';
  $('#sc-id').value = item ? item.id : '';
  $('#sc-icon').value = item ? item.icon : '☕';
  $('#sc-name').value = item ? item.name : '';
  const type = item ? item.type : 'expense';
  $('#sc-type').value = type;
  $('#sc-amount').value = item ? item.amount : '';

  const catNames = getCategoryList(type).map((c) => c.name);
  fillSelectOptions($('#sc-category'), catNames, item ? item.category : catNames[0]);
  fillSelectOptions($('#sc-payment'), PAYMENT_METHODS, item ? item.payment : PAYMENT_METHODS[0]);
  openModal('sc-modal');
}

async function deleteShortcut(id) {
  state.data.shortcuts = (state.data.shortcuts || []).filter((s) => s.id !== id);
  await dispatchMutation({ action: 'saveShortcuts', shortcuts: state.data.shortcuts }, '已刪除快捷鍵');
}

// ====== 匯出 CSV ======
function exportCsv() {
  const rows = state.data.transactions || [];
  if (rows.length === 0) {
    showToast('目前沒有明細可以匯出');
    return;
  }
  const header = ['日期', '類型', '分類', '支付方式', '項目備註', '金額'];
  const csvEscape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    header.map(csvEscape).join(','),
    ...rows.map((t) =>
      [t.date, t.type === 'income' ? '收入' : '支出', t.category, t.payment, t.note, t.amount]
        .map(csvEscape)
        .join(',')
    ),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `小日手帳明細_${formatLocalDate(new Date())}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('已匯出 CSV 檔案 ✓');
}

// ====== 事件綁定 ======
function bindEvents() {
  window.addEventListener('resize', applyPanelVisibility);
  window.addEventListener('online', () => {
    if (isGasConfigured(state.settings) && state.pendingQueue.length > 0) {
      syncWithSheet({ silent: false });
    }
  });

  // 導覽切換
  $$('.dtab-btn').forEach((btn) => btn.addEventListener('click', () => switchDesktopTab(btn.dataset.tab)));
  $$('.mnav-btn').forEach((btn) => btn.addEventListener('click', () => switchMobileTab(btn.dataset.mobileTab)));

  // 同步按鈕
  $('#btn-sync-now').addEventListener('click', () => syncWithSheet({ silent: false }));

  // 記一筆切換類型
  $$('.type-pill').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.entryType = btn.dataset.entryType;
      renderEntrySection();
    })
  );

  // 一鍵記帳開關
  $('#toggle-onetap').addEventListener('change', (e) => {
    state.settings.oneTapShortcut = e.target.checked;
    saveSettings(state.settings);
    showToast(e.target.checked ? '已開啟：點快捷鍵直接記帳' : '已關閉：點快捷鍵先帶入表單');
  });

  // 快速金額加減
  $$('.amt-chip[data-add]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const cur = Number($('#entry-amount').value) || 0;
      $('#entry-amount').value = cur + Number(btn.dataset.add);
    })
  );
  $('#btn-clear-amount').addEventListener('click', () => {
    $('#entry-amount').value = '';
    $('#entry-amount').focus();
  });
  $('#btn-date-today').addEventListener('click', () => {
    $('#entry-date').value = formatLocalDate(new Date());
    renderEntrySection();
  });
  $('#entry-date').addEventListener('change', renderEntrySection);

  $('#entry-form').addEventListener('submit', (e) => {
    e.preventDefault();
    submitNewTransaction();
  });

  // 月份切換
  $$('[data-month-nav]').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.currentMonth = shiftMonth(state.currentMonth, Number(btn.dataset.monthNav));
      renderLedgerSection();
      renderStatsSection();
    })
  );

  // 明細搜尋篩選
  $('#ledger-search').addEventListener('input', renderLedgerSection);
  $('#ledger-type-filter').addEventListener('change', renderLedgerSection);
  $('#ledger-cat-filter').addEventListener('change', renderLedgerSection);

  // 預算編輯
  $('#btn-edit-budgets').addEventListener('click', () => {
    state.budgetEditing = !state.budgetEditing;
    renderPlanSection();
  });

  $('#budget-editor-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const updated = $$('.budget-input')
      .map((inp) => ({ category: inp.dataset.cat, limit: Math.max(0, Number(inp.value) || 0) }))
      .filter((b) => b.limit > 0);
    state.data.budgets = updated;
    state.budgetEditing = false;
    await dispatchMutation({ action: 'saveBudgets', budgets: updated }, '預算設定已儲存 ✓');
  });

  // 固定收支 & 快捷鍵新增按鈕
  $('#btn-add-recurring').addEventListener('click', () => openRecurringModal(null));
  $('#btn-add-shortcut').addEventListener('click', () => openShortcutModal(null));

  // Modal 關閉
  $$('[data-close-modal]').forEach((btn) =>
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal))
  );
  $$('.modal-backdrop').forEach((bg) =>
    bg.addEventListener('click', (e) => {
      if (e.target === bg) bg.classList.add('hidden');
    })
  );

  // 編輯明細類型連動分類
  $('#edit-tx-type').addEventListener('change', (e) => {
    const cats = getCategoryList(e.target.value).map((c) => c.name);
    fillSelectOptions($('#edit-tx-category'), cats, cats[0]);
  });

  $('#tx-edit-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('#edit-tx-id').value;
    const idx = (state.data.transactions || []).findIndex((t) => t.id === id);
    if (idx === -1) return;

    const updatedTx = {
      ...state.data.transactions[idx],
      type: $('#edit-tx-type').value === 'income' ? 'income' : 'expense',
      date: $('#edit-tx-date').value,
      category: $('#edit-tx-category').value,
      payment: $('#edit-tx-payment').value,
      amount: Math.abs(Number($('#edit-tx-amount').value) || 0),
      note: $('#edit-tx-note').value.trim(),
      updatedAt: new Date().toISOString(),
    };
    state.data.transactions[idx] = updatedTx;
    closeModal('tx-modal');
    await dispatchMutation({ action: 'updateTransaction', transaction: updatedTx }, '已更新明細 ✓');
  });

  $('#btn-delete-tx').addEventListener('click', async () => {
    const id = $('#edit-tx-id').value;
    state.data.transactions = (state.data.transactions || []).filter((t) => t.id !== id);
    closeModal('tx-modal');
    await dispatchMutation({ action: 'deleteTransaction', id }, '已刪除該筆明細');
  });

  // 固定收支 Modal
  $('#rec-type').addEventListener('change', (e) => {
    const cats = getCategoryList(e.target.value).map((c) => c.name);
    fillSelectOptions($('#rec-category'), cats, cats[0]);
  });

  $('#rec-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const existingId = $('#rec-id').value;
    const oldItem = existingId ? state.data.recurring.find((r) => r.id === existingId) : null;
    const item = {
      id: existingId || uid('rec'),
      name: $('#rec-name').value.trim(),
      type: $('#rec-type').value === 'income' ? 'income' : 'expense',
      category: $('#rec-category').value,
      payment: $('#rec-payment').value,
      dayOfMonth: Math.min(28, Math.max(1, Number($('#rec-day').value) || 1)),
      amount: Math.abs(Number($('#rec-amount').value) || 0),
      enabled: true,
      lastPostedMonth: oldItem ? oldItem.lastPostedMonth : '',
    };

    if (existingId) {
      state.data.recurring = state.data.recurring.map((r) => (r.id === existingId ? item : r));
    } else {
      state.data.recurring.push(item);
    }
    closeModal('rec-modal');
    await dispatchMutation({ action: 'saveRecurring', recurring: state.data.recurring }, '固定收支已儲存 ✓');
  });

  // 快捷鍵 Modal
  $('#sc-type').addEventListener('change', (e) => {
    const cats = getCategoryList(e.target.value).map((c) => c.name);
    fillSelectOptions($('#sc-category'), cats, cats[0]);
  });

  $('#sc-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const existingId = $('#sc-id').value;
    const item = {
      id: existingId || uid('sc'),
      icon: $('#sc-icon').value.trim() || '✨',
      name: $('#sc-name').value.trim(),
      type: $('#sc-type').value === 'income' ? 'income' : 'expense',
      category: $('#sc-category').value,
      payment: $('#sc-payment').value,
      amount: Math.abs(Number($('#sc-amount').value) || 0),
    };
    if (existingId) {
      state.data.shortcuts = state.data.shortcuts.map((s) => (s.id === existingId ? item : s));
    } else {
      state.data.shortcuts.push(item);
    }
    closeModal('sc-modal');
    await dispatchMutation({ action: 'saveShortcuts', shortcuts: state.data.shortcuts }, '快捷鍵已儲存 ✓');
  });

  // 設定頁面
  $('#settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    state.settings.gasUrl = $('#setting-gas-url').value.trim();
    state.settings.token = $('#setting-token').value.trim();
    state.settings.currency = $('#setting-currency').value;
    saveSettings(state.settings);
    renderAll();

    if (isGasConfigured(state.settings)) {
      await dispatchMutation({ action: 'saveMeta', meta: { currency: state.settings.currency } });
      await syncWithSheet({ silent: false });
    } else {
      showToast('設定已儲存（目前為體驗模式）');
    }
  });

  $('#btn-test-gas').addEventListener('click', async () => {
    const tempSettings = {
      gasUrl: $('#setting-gas-url').value.trim(),
      token: $('#setting-token').value.trim(),
    };
    if (!isGasConfigured(tempSettings)) {
      showToast('請填入有效的 https:// Apps Script 網址');
      return;
    }
    try {
      showToast('正在測試連線...');
      const res = await gasGet(tempSettings, 'ping');
      showToast(`連線成功！試算表：${res.spreadsheetName || '已就緒'} ✓`, 3500);
    } catch (err) {
      showToast(`連線失敗：${err.message}`, 4000);
    }
  });

  $('#btn-export-csv').addEventListener('click', exportCsv);

  $('#btn-load-demo').addEventListener('click', () => {
    state.data = createDemoData();
    saveCachedData(state.data);
    renderAll();
    showToast('已載入示範帳本資料 ✨');
  });

  $('#btn-clear-local').addEventListener('click', () => {
    state.data = { transactions: [], budgets: [], recurring: [], shortcuts: [], meta: {} };
    state.pendingQueue = [];
    saveCachedData(state.data);
    savePendingQueue([]);
    renderAll();
    showToast('已清除本機快取');
  });
}

init();
