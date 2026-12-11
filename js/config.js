export const STORAGE_KEYS = {
  SETTINGS: 'techo_kakeibo_settings_v1',
  CACHE: 'techo_kakeibo_cache_v1',
  QUEUE: 'techo_kakeibo_queue_v1',
  CUSTOM_CATEGORIES: 'techo_kakeibo_custom_cats_v1',
};

export const DEFAULT_EXPENSE_CATEGORIES = [
  { name: '餐飲', icon: '🍙', color: '#DF7E66', bg: '#FCECE7' },
  { name: '飲品', icon: '🧋', color: '#D89A5B', bg: '#FDF1E3' },
  { name: '交通', icon: '🚇', color: '#7098AE', bg: '#EAF2F6' },
  { name: '購物', icon: '🛍️', color: '#B980A2', bg: '#F6EBF1' },
  { name: '居住', icon: '🏡', color: '#7EA185', bg: '#ECF3EA' },
  { name: '娛樂', icon: '🎬', color: '#8F80B8', bg: '#EFEBF7' },
  { name: '醫療', icon: '💊', color: '#CC6B6B', bg: '#FBEAEA' },
  { name: '其他', icon: '📎', color: '#998A7C', bg: '#F2EEE8' },
];

export const DEFAULT_INCOME_CATEGORIES = [
  { name: '薪資', icon: '💼', color: '#6E9C7B', bg: '#E7F3EA' },
  { name: '獎金', icon: '🎁', color: '#D29843', bg: '#FBF2E0' },
  { name: '投資', icon: '📈', color: '#6D92AC', bg: '#E8F1F6' },
  { name: '副業', icon: '✨', color: '#A87FAD', bg: '#F4ECF6' },
  { name: '其他', icon: '🍀', color: '#849E91', bg: '#ECF3EF' },
];

export const PAYMENT_METHODS = ['現金', '行動支付', '信用卡', '銀行轉帳'];

export const CURRENCY_OPTIONS = ['NT$', '¥', '$', '€'];

export const DEFAULT_BUDGETS = [
  { category: '總預算', limit: 25000 },
  { category: '餐飲', limit: 8000 },
  { category: '飲品', limit: 1500 },
  { category: '交通', limit: 2500 },
  { category: '購物', limit: 4000 },
];

export const DEFAULT_SHORTCUTS = [
  { id: 'sc_1', name: '早餐', type: 'expense', category: '餐飲', payment: '現金', amount: 65, icon: '🥐' },
  { id: 'sc_2', name: '午餐', type: 'expense', category: '餐飲', payment: '行動支付', amount: 120, icon: '🍱' },
  { id: 'sc_3', name: '拿鐵咖啡', type: 'expense', category: '飲品', payment: '行動支付', amount: 85, icon: '☕' },
  { id: 'sc_4', name: '捷運通勤', type: 'expense', category: '交通', payment: '行動支付', amount: 35, icon: '🚇' },
];

export function formatLocalDate(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getMonthKey(dateStr) {
  return String(dateStr || '').slice(0, 7);
}

export function createDemoData() {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const todayDay = now.getDate();

  const d = (monthOffset, day) => {
    const dt = new Date(y, m + monthOffset, Math.min(day, 28));
    return formatLocalDate(dt);
  };

  const transactions = [
    { id: 'demo_1', date: d(0, Math.max(1, todayDay)), type: 'expense', category: '飲品', payment: '行動支付', note: '燕麥拿鐵', amount: 95, createdAt: '', updatedAt: '' },
    { id: 'demo_2', date: d(0, Math.max(1, todayDay)), type: 'expense', category: '餐飲', payment: '行動支付', note: '日式咖哩飯', amount: 165, createdAt: '', updatedAt: '' },
    { id: 'demo_3', date: d(0, Math.max(1, todayDay - 1)), type: 'expense', category: '交通', payment: '行動支付', note: '捷運儲值', amount: 400, createdAt: '', updatedAt: '' },
    { id: 'demo_4', date: d(0, Math.max(1, todayDay - 1)), type: 'expense', category: '購物', payment: '信用卡', note: '手帳貼紙與鋼筆墨水', amount: 580, createdAt: '', updatedAt: '' },
    { id: 'demo_5', date: d(0, Math.max(1, todayDay - 2)), type: 'expense', category: '餐飲', payment: '現金', note: '超市買菜與水果', amount: 640, createdAt: '', updatedAt: '' },
    { id: 'demo_6', date: d(0, 5), type: 'income', category: '薪資', payment: '銀行轉帳', note: '本月薪資入帳', amount: 48000, createdAt: '', updatedAt: '' },
    { id: 'demo_7', date: d(0, 1), type: 'expense', category: '居住', payment: '銀行轉帳', note: '本月房租', amount: 11500, createdAt: '', updatedAt: '' },
    // 上幾個月趨勢示範
    { id: 'demo_p1_1', date: d(-1, 5), type: 'income', category: '薪資', payment: '銀行轉帳', note: '薪資', amount: 48000, createdAt: '', updatedAt: '' },
    { id: 'demo_p1_2', date: d(-1, 1), type: 'expense', category: '居住', payment: '銀行轉帳', note: '房租', amount: 11500, createdAt: '', updatedAt: '' },
    { id: 'demo_p1_3', date: d(-1, 14), type: 'expense', category: '餐飲', payment: '行動支付', note: '餐飲月結', amount: 7200, createdAt: '', updatedAt: '' },
    { id: 'demo_p1_4', date: d(-1, 20), type: 'expense', category: '娛樂', payment: '信用卡', note: '電影與展覽', amount: 1950, createdAt: '', updatedAt: '' },
    { id: 'demo_p2_1', date: d(-2, 5), type: 'income', category: '薪資', payment: '銀行轉帳', note: '薪資', amount: 48000, createdAt: '', updatedAt: '' },
    { id: 'demo_p2_2', date: d(-2, 18), type: 'income', category: '副業', payment: '銀行轉帳', note: '設計接案', amount: 6500, createdAt: '', updatedAt: '' },
    { id: 'demo_p2_3', date: d(-2, 1), type: 'expense', category: '居住', payment: '銀行轉帳', note: '房租', amount: 11500, createdAt: '', updatedAt: '' },
    { id: 'demo_p2_4', date: d(-2, 12), type: 'expense', category: '餐飲', payment: '現金', note: '聚餐與日常飲食', amount: 8100, createdAt: '', updatedAt: '' },
    { id: 'demo_p3_1', date: d(-3, 5), type: 'income', category: '薪資', payment: '銀行轉帳', note: '薪資', amount: 46000, createdAt: '', updatedAt: '' },
    { id: 'demo_p3_2', date: d(-3, 1), type: 'expense', category: '居住', payment: '銀行轉帳', note: '房租', amount: 11500, createdAt: '' },
    { id: 'demo_p3_3', date: d(-3, 16), type: 'expense', category: '購物', payment: '信用卡', note: '換季衣物', amount: 4600, createdAt: '', updatedAt: '' },
  ];

  const curMonth = getMonthKey(formatLocalDate(now));
  const recurring = [
    { id: 'rec_1', name: '每月房租', type: 'expense', category: '居住', payment: '銀行轉帳', amount: 11500, dayOfMonth: 1, enabled: true, lastPostedMonth: curMonth },
    { id: 'rec_2', name: '串流與雲端訂閱', type: 'expense', category: '娛樂', payment: '信用卡', amount: 390, dayOfMonth: 15, enabled: true, lastPostedMonth: '' },
    { id: 'rec_3', name: '每月薪資', type: 'income', category: '薪資', payment: '銀行轉帳', amount: 48000, dayOfMonth: 5, enabled: true, lastPostedMonth: curMonth },
  ];

  return {
    transactions,
    budgets: [...DEFAULT_BUDGETS],
    recurring,
    shortcuts: [...DEFAULT_SHORTCUTS],
    meta: { currency: 'NT$' },
  };
}
