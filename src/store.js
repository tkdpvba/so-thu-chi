import { uid, todayStr, debounce } from './utils.js';

const KEY = 'stc.v1';
export const KINDS = { w: 'wallets', c: 'categories', t: 'transactions', b: 'budgets', m: 'merchants' };

export const PALETTE = ['#f97316', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#eab308', '#ef4444', '#06b6d4', '#84cc16', '#6366f1', '#f43f5e', '#0ea5e9', '#a855f7', '#22c55e'];

// [tên, emoji, [[con, emoji], ...]]
const CHI = [
  ['Ăn uống', '🍜', [['Đi chợ/siêu thị', '🛒'], ['Ăn tiệm', '🍽️'], ['Cafe', '☕'], ['Ăn sáng', '🥖'], ['Ăn trưa', '🍱'], ['Ăn tối', '🍲']]],
  ['Dịch vụ sinh hoạt', '💡', [['Điện', '⚡'], ['Nước', '🚰'], ['Internet', '🌐'], ['Gas', '🔥'], ['Truyền hình', '📺'], ['Điện thoại di động', '📱'], ['Điện thoại cố định', '☎️'], ['Thuê người giúp việc', '🧹']]],
  ['Đi lại', '🚗', [['Xăng xe', '⛽'], ['Bảo hiểm xe', '🛡️'], ['Sửa chữa, bảo dưỡng xe', '🔧'], ['Gửi xe', '🅿️'], ['Rửa xe', '🧽'], ['Taxi/thuê xe', '🚕']]],
  ['Con cái', '👶', [['Học phí', '🎓'], ['Sách vở', '📚'], ['Sữa', '🍼'], ['Đồ chơi', '🧸'], ['Tiền tiêu vặt', '🪙']]],
  ['Trang phục', '👕', [['Quần áo', '👗'], ['Giầy dép', '👟'], ['Phụ kiện khác', '👜']]],
  ['Hiếu hỉ', '🎁', [['Cưới xin', '💒'], ['Ma chay', '🕯️'], ['Thăm hỏi', '💐'], ['Biếu tặng', '🎀']]],
  ['Sức khỏe', '💊', [['Khám chữa bệnh', '🩺'], ['Thuốc men', '💊'], ['Thể thao', '🏃']]],
  ['Nhà cửa', '🛋️', [['Mua sắm đồ đạc', '🪑'], ['Sửa chữa nhà cửa', '🔨'], ['Thuê nhà', '🔑']]],
  ['Hưởng thụ', '🎉', [['Vui chơi giải trí', '🎮'], ['Du lịch', '✈️'], ['Làm đẹp', '💅'], ['Phim ảnh ca nhạc', '🎬'], ['Mỹ phẩm', '💄']]],
  ['Phát triển bản thân', '📈', [['Học hành', '✏️'], ['Giao lưu, quan hệ', '🤝']]],
  ['Cho vay', '🤲', []],
  ['Trả nợ', '💸', []],
  ['Ngân hàng', '🏦', [['Phí chuyển khoản', '🧾']]],
  ['Chi khác', '📦', []],
];
const THU = [
  ['Lương', '💰'], ['Thưởng', '🏆'], ['Được cho/tặng', '🎁'], ['Tiền lãi', '📈'],
  ['Lãi tiết kiệm', '🏦'], ['Đi vay', '🤝'], ['Thu nợ', '💵'], ['Thu khác', '➕'],
];

const slug = (s) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

export function defaultCategories() {
  const out = [];
  let order = 0;
  CHI.forEach(([name, icon, kids], i) => {
    const color = PALETTE[i % PALETTE.length];
    const pid = 'c_chi_' + slug(name);
    out.push({ id: pid, name, type: 'chi', parentId: null, icon, color, order: order++, updatedAt: 0 });
    kids.forEach(([n, ic]) =>
      out.push({ id: pid + '__' + slug(n), name: n, type: 'chi', parentId: pid, icon: ic, color, order: order++, updatedAt: 0 })
    );
  });
  THU.forEach(([name, icon], i) => {
    out.push({ id: 'c_thu_' + slug(name), name, type: 'thu', parentId: null, icon, color: PALETTE[(i + 4) % PALETTE.length], order: order++, updatedAt: 0 });
  });
  return out;
}

export const WALLET_TYPES = [['cash', 'Tiền mặt', '💵'], ['bank', 'Ngân hàng', '🏦'], ['ewallet', 'Ví điện tử', '📱'], ['card', 'Thẻ tín dụng', '💳'], ['other', 'Khác', '👛']];
export const wtype = (w) => (w && w.type) || 'cash';
export const WALLET_ICONS = ['💵', '🏦', '💳', '📱', '👛', '🐷', '📦'];
export const WALLET_ID_CASH = 'w_tien_mat';

function fresh() {
  return {
    v: 1,
    wallets: [{ id: WALLET_ID_CASH, name: 'Tiền mặt', type: 'cash', icon: '💵', balance0: 0, updatedAt: 0 }],
    categories: defaultCategories(),
    transactions: [],
    budgets: [],
    merchants: [],
    dirty: {},
    meta: { lastPull: 0, lastSync: 0, mailTo: '', lastWallet: WALLET_ID_CASH },
  };
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && s.v === 1) {
      const f = fresh();
      s.meta = { ...f.meta, ...(s.meta || {}) };
      s.dirty = s.dirty || {};
      s.merchants = s.merchants || [];
      // bổ sung danh mục mặc định mới nếu thiếu
      const have = new Set(s.categories.map((c) => c.id));
      f.categories.forEach((c) => !have.has(c.id) && s.categories.push(c));
      return s;
    }
  } catch (e) {
    console.warn('load state failed', e);
  }
  return fresh();
}

let state = load();
const listeners = new Set();
const persist = debounce(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('save failed', e);
  }
}, 250);
export const flush = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (e) {
    /* ignore */
  }
};
document.addEventListener('visibilitychange', () => document.hidden && flush());

export const get = () => state;
export const onChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = () => listeners.forEach((fn) => fn());
export function commit(silent = false) {
  persist();
  if (!silent) emit();
}

export const list = (kind) => state[KINDS[kind]];
export const find = (kind, id) => list(kind).find((x) => x.id === id);

/** Thêm mới / cập nhật một bản ghi; trả về bản ghi. */
export function save(kind, obj) {
  const arr = list(kind);
  const now = Date.now();
  let rec = obj.id ? arr.find((x) => x.id === obj.id) : null;
  if (rec) Object.assign(rec, obj, { updatedAt: now });
  else {
    rec = { ...obj, id: obj.id || uid(), updatedAt: now };
    arr.push(rec);
  }
  state.dirty[kind + ':' + rec.id] = 1;
  commit();
  return rec;
}

export function remove(kind, id) {
  const rec = find(kind, id);
  if (!rec) return;
  rec.deleted = true;
  rec.updatedAt = Date.now();
  state.dirty[kind + ':' + id] = 1;
  commit();
}

/** Áp dụng bản ghi từ máy chủ (không đánh dấu dirty). Trả về true nếu có thay đổi. */
export function applyRemote(kind, rec) {
  const arr = list(kind);
  const i = arr.findIndex((x) => x.id === rec.id);
  if (i < 0) arr.push(rec);
  else if ((rec.updatedAt || 0) > (arr[i].updatedAt || 0)) arr[i] = rec;
  else return false;
  delete state.dirty[kind + ':' + rec.id];
  return true;
}

export function markAllDirty() {
  for (const kind of Object.keys(KINDS))
    for (const r of list(kind)) if ((r.updatedAt || 0) > 0) state.dirty[kind + ':' + r.id] = 1;
  commit(true);
}

export function resetAll() {
  state = fresh();
  flush();
  emit();
}

/** Thay toàn bộ dữ liệu (dùng khi nhập bản sao lưu). */
export function replaceAll(next) {
  state = { ...fresh(), ...next, v: 1 };
  flush();
  emit();
}

// ---------- Truy vấn ----------
export const alive = (arr) => arr.filter((x) => !x.deleted);
export const wallets = () => alive(state.wallets);
export const categories = (type) =>
  alive(state.categories).filter((c) => !type || c.type === type).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'vi'));
export const merchants = () =>
  alive(state.merchants).slice().sort((a, b) => merchantStats(b.id).count - merchantStats(a.id).count || a.name.localeCompare(b.name, 'vi'));
export const merchantById = (id) => state.merchants.find((m) => m.id === id && !m.deleted);
export const merchantByKey = (key) => alive(state.merchants).find((m) => (m.keys || []).includes(key));
export function merchantStats(id) {
  let count = 0, total = 0;
  for (const t of alive(state.transactions)) if (t.merchantId === id && t.type === 'chi') { count++; total += t.amount; }
  return { count, total };
}
export const normName = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
export const catById = (id) => state.categories.find((c) => c.id === id);
export const walletById = (id) => state.wallets.find((w) => w.id === id);
export const children = (pid) => categories().filter((c) => c.parentId === pid);
export const rootOf = (c) => (c && c.parentId ? catById(c.parentId) || c : c);

export function transactions({ from, to, type, walletId, catId, q } = {}) {
  const needle = q ? q.trim().toLowerCase() : '';
  return alive(state.transactions)
    .filter((t) => {
      if (from && t.date < from) return false;
      if (to && t.date > to) return false;
      if (type && t.type !== type) return false;
      if (walletId && t.walletId !== walletId && t.toWalletId !== walletId) return false;
      if (catId) {
        const c = catById(t.categoryId);
        if (!c || (c.id !== catId && c.parentId !== catId)) return false;
      }
      if (needle) {
        const c = catById(t.categoryId);
        const mm = t.merchantId ? merchantById(t.merchantId) : null;
        const hay = ((t.note || '') + ' ' + (c ? c.name : '') + ' ' + (mm ? mm.name : '') + ' ' + String(t.amount)).toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    })
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.updatedAt - a.updatedAt));
}

export function totals(txs) {
  let thu = 0, chi = 0;
  for (const t of txs) {
    if (t.type === 'thu') thu += t.amount;
    else if (t.type === 'chi') chi += t.amount;
  }
  return { thu, chi, net: thu - chi };
}

export function walletBalance(id) {
  const w = walletById(id);
  if (!w) return 0;
  let b = w.balance0 || 0;
  for (const t of alive(state.transactions)) {
    if (t.type === 'thu' && t.walletId === id) b += t.amount;
    else if (t.type === 'chi' && t.walletId === id) b -= t.amount;
    else if (t.type === 'chuyen') {
      if (t.walletId === id) b -= t.amount;
      if (t.toWalletId === id) b += t.amount;
    }
  }
  return b;
}
export const totalBalance = () => wallets().reduce((s, w) => s + walletBalance(w.id), 0);

/** Gom theo danh mục gốc. */
export function byCategory(txs, type) {
  const map = new Map();
  let total = 0;
  for (const t of txs) {
    if (t.type !== type) continue;
    const c = catById(t.categoryId);
    const root = rootOf(c) || { id: 'none', name: 'Chưa phân loại', icon: '❓', color: '#94a3b8' };
    let e = map.get(root.id);
    if (!e) map.set(root.id, (e = { id: root.id, name: root.name, icon: root.icon, color: root.color, amount: 0, count: 0, kids: new Map() }));
    e.amount += t.amount;
    e.count++;
    total += t.amount;
    if (c && c.parentId) {
      const k = e.kids.get(c.id) || { id: c.id, name: c.name, icon: c.icon, amount: 0 };
      k.amount += t.amount;
      e.kids.set(c.id, k);
    }
  }
  return [...map.values()]
    .sort((a, b) => b.amount - a.amount)
    .map((e) => ({ ...e, pct: total ? (e.amount / total) * 100 : 0, kids: [...e.kids.values()].sort((a, b) => b.amount - a.amount) }));
}

export function budgetSpent(b, from, to) {
  return totals(transactions({ from, to, type: 'chi', catId: b.categoryId })).chi;
}

export const newTx = (type = 'chi') => ({
  type,
  amount: 0,
  categoryId: null,
  walletId: state.meta.lastWallet && walletById(state.meta.lastWallet) && !walletById(state.meta.lastWallet).deleted ? state.meta.lastWallet : wallets()[0]?.id,
  toWalletId: null,
  date: todayStr(),
  note: '',
  merchant: '',
  merchantKey: null,
});
