const nf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
export const fmt = (n) => nf.format(Math.round(n || 0));
export const money = (n) => fmt(n) + ' ₫';
export function short(n) {
  const a = Math.abs(n);
  const s = n < 0 ? '-' : '';
  if (a >= 1e9) return s + trim(a / 1e9) + ' tỷ';
  if (a >= 1e6) return s + trim(a / 1e6) + ' tr';
  if (a >= 1e3) return s + trim(a / 1e3) + 'k';
  return s + Math.round(a);
}
const trim = (x) => String(Math.round(x * 10) / 10).replace('.', ',');
export const parseMoney = (s) => parseInt(String(s || '').replace(/\D/g, ''), 10) || 0;
export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

const p2 = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const todayStr = () => ymd(new Date());
export const parseYmd = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (s, n) => {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
export const monthStart = (y, m) => `${y}-${p2(m + 1)}-01`;
export const monthEnd = (y, m) => ymd(new Date(y, m + 1, 0));
export const WEEKDAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
export const weekdayOf = (s) => WEEKDAYS[parseYmd(s).getDay()];
export const dmy = (s) => {
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
};
export function dayLabel(s) {
  const t = todayStr();
  if (s === t) return 'Hôm nay';
  if (s === addDays(t, -1)) return 'Hôm qua';
  return weekdayOf(s);
}
/** Khoảng thời gian theo kiểu báo cáo. cursor = {y,m} hoặc ngày ymd. */
export function periodRange(kind, ref) {
  const d = parseYmd(ref);
  const y = d.getFullYear(), m = d.getMonth();
  if (kind === 'week') {
    const dow = (d.getDay() + 6) % 7; // thứ hai = 0
    const from = addDays(ref, -dow);
    return { from, to: addDays(from, 6), label: `${dmy(from).slice(0, 5)} - ${dmy(addDays(from, 6)).slice(0, 5)}` };
  }
  if (kind === 'quarter') {
    const q = Math.floor(m / 3);
    return { from: monthStart(y, q * 3), to: monthEnd(y, q * 3 + 2), label: `Quý ${q + 1}/${y}` };
  }
  if (kind === 'year') return { from: `${y}-01-01`, to: `${y}-12-31`, label: `Năm ${y}` };
  return { from: monthStart(y, m), to: monthEnd(y, m), label: `Tháng ${m + 1}/${y}` };
}
export function shiftPeriod(kind, ref, dir) {
  const d = parseYmd(ref);
  if (kind === 'week') return addDays(ref, 7 * dir);
  if (kind === 'quarter') d.setMonth(d.getMonth() + 3 * dir, 1);
  else if (kind === 'year') d.setFullYear(d.getFullYear() + dir, 0, 1);
  else d.setMonth(d.getMonth() + dir, 1);
  return ymd(d);
}
export const debounce = (fn, ms) => {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};
export const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || '').trim());
/** Chuyển số điện thoại VN sang dạng E.164 (+84...). */
export function toE164(raw) {
  let s = String(raw || '').replace(/[\s.\-()]/g, '');
  if (s.startsWith('+')) return /^\+\d{8,15}$/.test(s) ? s : null;
  if (s.startsWith('00')) s = '+' + s.slice(2);
  else if (s.startsWith('84') && s.length >= 11) s = '+' + s;
  else if (s.startsWith('0')) s = '+84' + s.slice(1);
  else return null;
  return /^\+\d{8,15}$/.test(s) ? s : null;
}
/** Số tiền ngắn cho ô lịch: 154k, 1tr, 1,5tr */
export function shortCal(n) {
  const a = Math.abs(n);
  if (a >= 1e9) return trim(a / 1e9) + 'tỷ';
  if (a >= 1e6) return trim(a / 1e6) + 'tr';
  if (a >= 1e3) return Math.round(a / 1e3) + 'k';
  return String(Math.round(a));
}
