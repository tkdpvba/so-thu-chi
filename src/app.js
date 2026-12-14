import './style.css';
import { Capacitor } from '@capacitor/core';
import * as S from './store.js';
import {
  fmt, money, short, esc, parseMoney, todayStr, addDays, dmy, dayLabel, periodRange, shiftPeriod,
  monthStart, monthEnd, parseYmd, isEmail, toE164, ymd, shortCal,
} from './utils.js';
import { parseEmv, decodeFile, startScan, stopScan, reattach } from './qr.js';
import { donut, bars } from './charts.js';
import * as A from './auth.js';
import { sync, onSync, syncNow, attachUser } from './sync.js';
import { isConfigured } from './firebase.js';

const $ = (s) => document.querySelector(s);
const native = Capacitor.isNativePlatform();

const ui = {
  tab: 'home',
  ledger: { ref: todayStr(), type: '', q: '', wallet: '' },
  report: { kind: 'month', ref: todayStr(), type: 'chi', wallet: '' },
  user: null,
};
let ov = [];

const tint = (hex) => (hex || '#94a3b8') + '26';
const icoSpan = (c) => `<span class="ico" style="background:${tint(c?.color)}">${c ? c.icon : '❓'}</span>`;
const TYPE_NAME = { chi: 'Chi tiêu', thu: 'Thu nhập', chuyen: 'Chuyển khoản' };
const sign = (t) => (t.type === 'chi' ? '-' : t.type === 'thu' ? '+' : '');
const amtCls = (t) => (t.type === 'chi' ? 'chi' : t.type === 'thu' ? 'thu' : 'mut');

// ------------------------------------------------------------ tiện ích UI
let toastT;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), 2600);
}
const top = () => ov[ov.length - 1];
function openOv(o) {
  o.fresh = true;
  ov.push(o);
  render();
}
function closeOv() {
  ov.pop();
  render();
}
function ask(msg, { ok = 'Đồng ý', danger = false } = {}) {
  return new Promise((resolve) => openOv({ name: 'confirm', kind: 'sheet', msg, ok, danger, resolve }));
}

// ------------------------------------------------------------- Màn hình chính
function syncChip() {
  if (!isConfigured()) return '';
  if (!ui.user) return `<button class="syncchip" data-act="open" data-v="login">☁️ Đăng nhập để sao lưu</button>`;
  if (sync.status === 'syncing') return `<span class="syncchip"><span class="spin"></span> Đang đồng bộ</span>`;
  if (sync.status === 'error') return `<button class="syncchip err" data-act="sync">⚠️ Lỗi đồng bộ · thử lại</button>`;
  return `<button class="syncchip ok" data-act="sync">☁️ Đã sao lưu</button>`;
}

function txRow(t) {
  if (t.type === 'chuyen') {
    const a = S.walletById(t.walletId), b = S.walletById(t.toWalletId);
    return `<button class="tx" data-act="tx-edit" data-id="${t.id}"><span class="ico" style="background:#e8eefc">🔁</span>
      <span class="sp"><div class="b ell">Chuyển khoản</div><div class="sm mut ell">${esc(a?.name || '?')} → ${esc(b?.name || '?')}${t.note ? ' · ' + esc(t.note) : ''}</div></span>
      <span class="amt mut">${fmt(t.amount)}</span></button>`;
  }
  const c = S.catById(t.categoryId);
  const w = S.walletById(t.walletId);
  const mm = t.merchantId ? S.merchantById(t.merchantId) : null;
  const sub = [mm ? '🏪 ' + mm.name : '', t.note, w?.name].filter(Boolean).map(esc).join(' · ');
  return `<button class="tx" data-act="tx-edit" data-id="${t.id}">${icoSpan(c)}
    <span class="sp"><div class="b ell">${esc(c ? c.name : 'Chưa phân loại')}</div><div class="sm mut ell">${sub}</div></span>
    <span class="amt ${amtCls(t)}">${sign(t)}${fmt(t.amount)}</span></button>`;
}

function budgetRows(limit) {
  const pr = periodRange('month', todayStr());
  const rows = S.alive(S.get().budgets)
    .map((b) => {
      const c = S.catById(b.categoryId);
      const spent = S.budgetSpent(b, pr.from, pr.to);
      return { b, c, spent, ratio: b.amount ? spent / b.amount : 0 };
    })
    .filter((x) => x.c)
    .sort((a, b) => b.ratio - a.ratio)
    .slice(0, limit || 99);
  return rows
    .map(({ b, c, spent, ratio }) => {
      const col = ratio >= 1 ? 'var(--red)' : ratio >= 0.8 ? '#f59e0b' : 'var(--g)';
      return `<button class="crow" data-act="b-edit" data-id="${b.id}">${icoSpan(c)}
        <span class="sp"><div class="row"><b class="sp ell">${esc(c.name)}</b><span class="sm ${ratio >= 1 ? 'chi' : 'mut'}">${fmt(spent)} / ${fmt(b.amount)}</span></div>
        <div class="progress"><i style="width:${Math.min(100, ratio * 100)}%;background:${col}"></i></div>
        <div class="sm mut" style="margin-top:3px">${ratio >= 1 ? 'Vượt ' + fmt(spent - b.amount) : 'Còn ' + fmt(b.amount - spent)}</div></span></button>`;
    })
    .join('');
}

const p2 = (n) => String(n).padStart(2, '0');
function calendarCard(y, m, txs, wide) {
  const first = (new Date(y, m, 1).getDay() + 6) % 7;
  const days = new Date(y, m + 1, 0).getDate();
  const map = {};
  let total = 0;
  for (const t of txs) if (t.type === 'chi') { map[t.date] = (map[t.date] || 0) + t.amount; total += t.amount; }
  const t0 = todayStr();
  const tp = parseYmd(t0);
  const cur = tp.getFullYear() === y && tp.getMonth() === m;
  const past = new Date(y, m, 1) < new Date(tp.getFullYear(), tp.getMonth(), 1);
  const elapsed = cur ? tp.getDate() : past ? days : 0;
  const avg = elapsed ? total / elapsed : 0;
  const max = Math.max(1, ...Object.values(map));
  const pre = `${y}-${p2(m + 1)}-`;
  let cells = '';
  for (let i = 0; i < first; i++) cells += '<span></span>';
  for (let d = 1; d <= days; d++) {
    const date = pre + p2(d);
    const v = map[date] || 0;
    const a = v ? 0.14 + 0.56 * Math.pow(v / max, 0.65) : 0;
    cells += `<button class="cal-d ${date === t0 ? 'today' : ''} ${date > t0 ? 'fut' : ''}" data-act="day" data-d="${date}" style="${v ? `background:rgba(220,60,60,${a.toFixed(2)})` : ''}"><b>${d}</b><small>${v ? shortCal(v) : ''}</small></button>`;
  }
  return `<div class="card cal"><div class="sm mut" style="text-align:center">Tổng chi tháng ${m + 1}/${y}</div>
    <div class="calbig">${money(total)}</div>
    <div class="sm mut" style="text-align:center;margin-bottom:10px">${elapsed ? 'Trung bình ' + money(avg) + ' mỗi ngày' : 'Chưa có dữ liệu'}</div>
    <div class="calgrid">${['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((h) => `<i class="calh">${h}</i>`).join('')}${cells}</div></div>`;
}

function home() {
  const pr = periodRange('month', todayStr());
  const txs = S.transactions({ from: pr.from, to: pr.to });
  const t = S.totals(txs);
  const cats = S.byCategory(txs, 'chi');
  const legend = cats
    .slice(0, 5)
    .map((c) => `<div class="lg"><i class="dot" style="background:${c.color}"></i><span class="sp ell">${esc(c.name)}</span><b>${c.pct.toFixed(0)}%</b></div>`)
    .join('');
  const recent = S.transactions().slice(0, 6);
  const brows = budgetRows(3);
  return `
  <div class="top"><b>Sổ Thu Chi</b>${syncChip()}</div>
  <div class="card balance">
    <div class="sm" style="opacity:.85">Tổng số dư</div>
    <div class="big">${money(S.totalBalance())}</div>
    <div class="wchips">${S.wallets().map((w) => `<div class="wchip"><small>${w.icon} ${esc(w.name)}</small><b>${fmt(S.walletBalance(w.id))}</b></div>`).join('')}</div>
  </div>
  <button class="btn sec full" style="margin-bottom:12px" data-act="scan-open">📷 Quét mã QR để ghi chi tiêu</button>
  <div class="grid2">
    <div class="stat"><small>Thu tháng này</small><b class="thu">${money(t.thu)}</b></div>
    <div class="stat"><small>Chi tháng này</small><b class="chi">${money(t.chi)}</b></div>
  </div>
  ${calendarCard(parseYmd(pr.from).getFullYear(), parseYmd(pr.from).getMonth(), txs)}
  <div class="card"><h3>Chi tiêu ${pr.label.toLowerCase()}</h3>
    ${cats.length
      ? `<div class="donutrow">${donut(cats, { top: short(t.chi), bottom: 'đã chi' })}<div class="legend">${legend}</div></div>`
      : `<div class="empty" style="padding:10px"><span class="em">🧾</span>Chưa có khoản chi nào trong tháng này</div>`}
  </div>
  ${brows ? `<div class="card"><div class="more-h"><h3 style="margin:0">Ngân sách</h3><button class="link sm" data-act="open" data-v="budgets">Xem tất cả</button></div>${brows}</div>` : ''}
  <div class="more-h" style="margin:4px 4px 8px"><h3 style="margin:0">Giao dịch gần đây</h3><button class="link sm" data-act="tab" data-v="ledger">Xem tất cả</button></div>
  ${recent.length ? `<div class="group">${recent.map(txRow).join('')}</div>` : `<div class="card empty"><span class="em">✍️</span>Bấm nút <b>+</b> để ghi giao dịch đầu tiên</div>`}`;
}

// ------------------------------------------------------------- Sổ giao dịch
function ledgerFilters() {
  const L = ui.ledger;
  const types = [['', 'Tất cả'], ['chi', 'Chi'], ['thu', 'Thu'], ['chuyen', 'Chuyển']];
  const ws = S.wallets();
  return `<div class="pills">${types.map(([v, n]) => `<button class="pill ${L.type === v ? 'on' : ''}" data-act="l-type" data-v="${v}">${n}</button>`).join('')}</div>
  ${ws.length > 1 ? `<div class="pills"><button class="pill ${!L.wallet ? 'on' : ''}" data-act="l-wallet" data-v="">Mọi ví</button>${ws.map((w) => `<button class="pill ${L.wallet === w.id ? 'on' : ''}" data-act="l-wallet" data-v="${w.id}">${w.icon} ${esc(w.name)}</button>`).join('')}</div>` : ''}`;
}
function ledgerList() {
  const L = ui.ledger;
  const pr = periodRange('month', L.ref);
  const txs = S.transactions({ from: pr.from, to: pr.to, type: L.type || undefined, walletId: L.wallet || undefined, q: L.q });
  const t = S.totals(txs);
  let html = `<div class="sum3"><div><small>Thu</small><b class="thu">${fmt(t.thu)}</b></div><div><small>Chi</small><b class="chi">${fmt(t.chi)}</b></div><div><small>Chênh lệch</small><b class="${t.net < 0 ? 'chi' : 'thu'}">${fmt(t.net)}</b></div></div>`;
  if (!txs.length) return html + `<div class="card empty"><span class="em">📭</span>Không có giao dịch nào</div>`;
  let cur = '', buf = [];
  const flush = () => {
    if (!buf.length) return;
    const dt = S.totals(buf);
    const part = [dt.thu ? `<span class="thu">+${fmt(dt.thu)}</span>` : '', dt.chi ? `<span class="chi">-${fmt(dt.chi)}</span>` : ''].filter(Boolean).join(' ');
    html += `<div class="group"><div class="daysep"><span><b>${dayLabel(cur)}</b> · ${dmy(cur).slice(0, 5)}</span><span>${part}</span></div>${buf.map(txRow).join('')}</div>`;
    buf = [];
  };
  for (const x of txs) {
    if (x.date !== cur) { flush(); cur = x.date; }
    buf.push(x);
  }
  flush();
  return html;
}
function ledger() {
  const pr = periodRange('month', ui.ledger.ref);
  return `<h1>Sổ giao dịch</h1>
  <div class="monthbar"><button data-act="l-prev">‹</button><b>${pr.label}</b><button data-act="l-next">›</button></div>
  <input id="lq" class="search" placeholder="🔍 Tìm theo ghi chú, danh mục, số tiền" value="${esc(ui.ledger.q)}" />
  <div id="lfilters">${ledgerFilters()}</div>
  <div id="llist">${ledgerList()}</div>`;
}

// ---------------------------------------------------------------- Báo cáo
function report() {
  const R = ui.report;
  const pr = periodRange(R.kind, R.ref);
  const txs = S.transactions({ from: pr.from, to: pr.to, walletId: R.wallet || undefined });
  const tt = S.totals(txs);
  const cats = S.byCategory(txs, R.type);
  const total = R.type === 'chi' ? tt.chi : tt.thu;
  // xu hướng
  let series = [];
  if (R.kind === 'year' || R.kind === 'quarter') {
    const y = parseYmd(pr.from).getFullYear();
    const m0 = parseYmd(pr.from).getMonth();
    const n = R.kind === 'year' ? 12 : 3;
    for (let i = 0; i < n; i++) {
      const f = monthStart(y, m0 + i), e = monthEnd(y, m0 + i);
      const v = txs.filter((x) => x.type === R.type && x.date >= f && x.date <= e).reduce((s, x) => s + x.amount, 0);
      series.push({ label: 'T' + (m0 + i + 1), value: v });
    }
  } else {
    const map = {};
    txs.filter((x) => x.type === R.type).forEach((x) => (map[x.date] = (map[x.date] || 0) + x.amount));
    for (let d = pr.from; d <= pr.to; d = addDays(d, 1)) {
      const dt = parseYmd(d);
      series.push({ label: R.kind === 'week' ? ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][dt.getDay()] : String(dt.getDate()), value: map[d] || 0 });
    }
  }
  const kinds = [['week', 'Tuần'], ['month', 'Tháng'], ['quarter', 'Quý'], ['year', 'Năm']];
  return `<h1>Báo cáo</h1>
  <div class="seg">${kinds.map(([k, n]) => `<button class="${R.kind === k ? 'on' : ''}" data-act="r-kind" data-v="${k}">${n}</button>`).join('')}</div>
  <div class="monthbar"><button data-act="r-prev">‹</button><b>${pr.label}</b><button data-act="r-next">›</button></div>
  ${S.wallets().length > 1 ? `<div class="pills"><button class="pill ${!R.wallet ? 'on' : ''}" data-act="r-wallet" data-v="">Tất cả nguồn tiền</button>${S.wallets().map((w) => `<button class="pill ${R.wallet === w.id ? 'on' : ''}" data-act="r-wallet" data-v="${w.id}">${w.icon} ${esc(w.name)}</button>`).join('')}</div>` : ''}
  <div class="sum3"><div><small>Tổng thu</small><b class="thu">${fmt(tt.thu)}</b></div><div><small>Tổng chi</small><b class="chi">${fmt(tt.chi)}</b></div><div><small>Chênh lệch</small><b class="${tt.net < 0 ? 'chi' : 'thu'}">${fmt(tt.net)}</b></div></div>
  <div class="seg ${R.type}"><button class="${R.type === 'chi' ? 'on' : ''}" data-act="r-type" data-v="chi">Chi tiêu</button><button class="${R.type === 'thu' ? 'on' : ''}" data-act="r-type" data-v="thu">Thu nhập</button></div>
  ${R.kind === 'month' && R.type === 'chi' ? calendarCard(parseYmd(pr.from).getFullYear(), parseYmd(pr.from).getMonth(), txs) : ''}
  ${total
    ? `<div class="card"><div class="donutrow" style="justify-content:center">${donut(cats, { size: 170, thick: 26, top: short(total), bottom: R.type === 'chi' ? 'tổng chi' : 'tổng thu' })}</div></div>
       <div class="card"><h3>Theo thời gian</h3>${bars(series, { color: R.type === 'chi' ? '#ef6b4a' : '#0e9f6e' })}</div>
       <div class="card"><h3>Theo danh mục</h3>${cats.map((c) => `<button class="crow" data-act="r-cat" data-id="${c.id}">${icoSpan({ icon: c.icon, color: c.color })}
         <span class="sp"><div class="row"><b class="sp ell">${esc(c.name)}</b><b>${fmt(c.amount)}</b></div>
         <div class="progress"><i style="width:${c.pct.toFixed(1)}%;background:${c.color}"></i></div>
         <div class="sm mut" style="margin-top:3px">${c.pct.toFixed(1).replace('.', ',')}% · ${c.count} giao dịch</div></span></button>`).join('')}</div>`
    : `<div class="card empty"><span class="em">📊</span>Chưa có dữ liệu ${R.type === 'chi' ? 'chi tiêu' : 'thu nhập'} trong kỳ này</div>`}
  <button class="btn sec full" data-act="open" data-v="export">📤 Xuất báo cáo PDF / Excel</button>`;
}

// ------------------------------------------------------------------- Thêm
function more() {
  let acct;
  if (!isConfigured()) {
    acct = `<div class="card"><div class="acct"><div class="avatar">☁️</div><div class="sp"><b>Chưa bật sao lưu đám mây</b><div class="sm mut">Dán cấu hình Firebase để đăng nhập & sao lưu (xem SETUP.md)</div></div></div></div>`;
  } else if (!ui.user) {
    acct = `<div class="card"><div class="acct"><div class="avatar">👤</div><div class="sp"><b>Chưa đăng nhập</b><div class="sm mut">Đăng nhập để sao lưu và dùng trên nhiều máy</div></div></div>
      <button class="btn full" style="margin-top:12px" data-act="open" data-v="login">Đăng nhập / Đăng ký</button></div>`;
  } else {
    const last = S.get().meta.lastSync;
    const st = sync.status === 'syncing' ? 'Đang đồng bộ…' : sync.status === 'error' ? '⚠️ ' + sync.error : last ? 'Sao lưu lần cuối ' + new Date(last).toLocaleString('vi-VN') : 'Chưa sao lưu';
    acct = `<div class="card"><div class="acct"><div class="avatar">${ui.user.photoURL ? `<img src="${esc(ui.user.photoURL)}" width="48" height="48" style="border-radius:50%">` : '👤'}</div>
      <div class="sp"><b class="ell">${esc(A.userLabel(ui.user))}</b><div class="sm ${sync.status === 'error' ? 'chi' : 'mut'}">${esc(st)}</div></div></div>
      <div class="row" style="margin-top:12px"><button class="btn sec sp" data-act="sync">🔄 Sao lưu ngay</button><button class="btn out" data-act="logout">Đăng xuất</button></div></div>`;
  }
  const item = (ic, t, s, v) => `<button data-act="open" data-v="${v}"><span class="ico">${ic}</span><span class="sp"><b>${t}</b><div class="sm mut">${s}</div></span><span class="chev">›</span></button>`;
  return `<h1>Thêm</h1>${acct}
  <div class="menu">
    ${item('👛', 'Nguồn tiền', 'Tiền mặt, ngân hàng, ví điện tử…', 'wallets')}
    ${item('🗂️', 'Danh mục thu chi', 'Thêm, sửa, xóa danh mục', 'cats')}
    ${item('🏪', 'Quán quen', 'Quán hay ghé, tự nhớ danh mục và ví', 'merchants')}
    ${item('🎯', 'Ngân sách', 'Đặt hạn mức chi theo danh mục', 'budgets')}
    ${item('📤', 'Xuất dữ liệu', 'PDF, Excel · lưu về điện thoại', 'export')}
  </div>
  <div class="sm mut" style="text-align:center;margin-top:18px">Sổ Thu Chi · phiên bản 1.0</div>`;
}

const screens = { home, ledger, report, more };

// ---------------------------------------------------------------- Overlays
const OV = {};

// --- Thêm / sửa giao dịch
OV.tx = (o) => {
  const d = o.draft;
  const c = S.catById(d.categoryId);
  const w = S.walletById(d.walletId), w2 = S.walletById(d.toWalletId);
  const chuyen = d.type === 'chuyen';
  const seg = ['chi', 'thu', 'chuyen'];
  const sel = (label, val, act, extra = '') => `<button class="field" data-act="${act}" ${extra}><span class="lb">${label}</span><span class="v">${val}</span><span class="mut">›</span></button>`;
  return `<div class="ovl page ${o.fresh ? 'enter' : ''}" data-o><div class="panel" data-scroll-key="ov-tx">
    <div class="bar"><button class="ib" data-act="ov-close">✕</button><h2>${o.editId ? 'Sửa giao dịch' : 'Thêm giao dịch'}</h2><span style="width:42px"></span></div>
    <div class="body">
      ${!o.editId ? `<button class="btn sec full" style="margin-bottom:12px" data-act="scan-open">📷 Quét mã QR thanh toán</button>` : ''}
      ${d.qrInfo ? `<div class="sm mut" style="margin:-4px 2px 10px">📷 Từ mã QR: ${esc(d.qrInfo)}</div>` : ''}
      <div class="seg ${d.type}">${seg.map((k) => `<button class="${d.type === k ? 'on' : ''}" data-act="tx-type" data-v="${k}">${TYPE_NAME[k]}</button>`).join('')}</div>
      <div class="amountbox ${d.type}">
        <div class="cur">Số tiền (₫)</div>
        <input id="amt" data-f="amount" inputmode="numeric" placeholder="0" value="${d.amount ? fmt(d.amount) : ''}" autocomplete="off" />
        <div class="chips"><button data-act="amt-add" data-v="000">×1.000</button><button data-act="amt-add" data-v="10000">+10k</button><button data-act="amt-add" data-v="50000">+50k</button><button data-act="amt-add" data-v="100000">+100k</button><button data-act="amt-add" data-v="500000">+500k</button><button data-act="amt-add" data-v="clear">Xóa</button></div>
      </div>
      <div class="fg">
        ${chuyen ? '' : sel('Danh mục', c ? `${c.icon} ${esc(c.name)}` : '<span class="mut">Chọn danh mục</span>', 'pick-cat')}
        ${d.type === 'chi' ? `<div class="field"><span class="lb">Quán</span><span class="v"><input data-f="merchant" placeholder="Tên quán / nơi chi (tùy chọn)" value="${esc(d.merchant)}" maxlength="60" /></span></div>` : ''}
        ${sel(chuyen ? 'Từ ví' : 'Ví', w ? `${w.icon} ${esc(w.name)}` : '<span class="mut">Chọn ví</span>', 'pick-wallet', 'data-w="walletId"')}
        ${chuyen ? sel('Đến ví', w2 ? `${w2.icon} ${esc(w2.name)}` : '<span class="mut">Chọn ví</span>', 'pick-wallet', 'data-w="toWalletId"') : ''}
        <div class="field"><span class="lb">Ngày</span><span class="v wrap"><input class="dt" type="date" data-f="date" value="${d.date}" max="2100-12-31" /><button class="kid" data-act="date-set" data-v="0">Hôm nay</button><button class="kid" data-act="date-set" data-v="-1">Hôm qua</button></span></div>
        <div class="field"><span class="lb">Ghi chú</span><span class="v"><input data-f="note" placeholder="Không bắt buộc" value="${esc(d.note)}" maxlength="200" /></span></div>
      </div>
      ${d.type === 'chi' && S.merchants().length ? `<span class="lbl">Quán quen</span><div class="pills" style="flex-wrap:wrap">${S.merchants().slice(0, 8).map((m) => `<button class="pill ${d.merchant && S.normName(d.merchant) === S.normName(m.name) ? 'on' : ''}" data-act="m-pick" data-id="${m.id}">🏪 ${esc(m.name)}</button>`).join('')}</div>` : ''}
    </div>
    <div class="foot">${o.editId ? `<button class="btn danger" data-act="tx-del">Xóa</button>` : `<button class="btn sec" data-act="tx-save-more">Lưu & thêm tiếp</button>`}<button class="btn" data-act="tx-save">Lưu</button></div>
  </div></div>`;
};

OV.catpick = (o) => {
  const type = o.type;
  const parents = S.categories(type).filter((c) => !c.parentId);
  const sel = top().draft?.categoryId ?? o.current;
  return `<div class="ovl sheet ${o.fresh ? 'enter' : ''}" data-o><div class="backdrop" data-act="ov-close"></div><div class="panel" data-scroll-key="ov-catpick">
    <h3>Chọn danh mục ${type === 'chi' ? 'chi tiêu' : 'thu nhập'}</h3>
    ${parents.map((p) => {
      const kids = S.children(p.id);
      return `<div class="catgrp"><button class="ph ${sel === p.id ? 'on' : ''}" data-act="set-cat" data-id="${p.id}">${icoSpan(p)}<span class="sp">${esc(p.name)}</span></button>
        ${kids.length ? `<div class="kids">${kids.map((k) => `<button class="kid ${sel === k.id ? 'on' : ''}" data-act="set-cat" data-id="${k.id}">${k.icon} ${esc(k.name)}</button>`).join('')}</div>` : ''}</div>`;
    }).join('')}
    <button class="btn sec full" data-act="c-new" data-type="${type}">+ Thêm danh mục mới</button>
  </div></div>`;
};

OV.walletpick = (o) => `<div class="ovl sheet ${o.fresh ? 'enter' : ''}" data-o><div class="backdrop" data-act="ov-close"></div><div class="panel">
  <h3>Chọn ví</h3>
  <div class="group" style="box-shadow:none;border:1px solid var(--line)">${S.wallets().map((w) => `<button class="tx" data-act="set-wallet" data-id="${w.id}"><span class="ico" style="background:var(--g-l)">${w.icon}</span><span class="sp"><b>${esc(w.name)}</b></span><span class="mut">${fmt(S.walletBalance(w.id))}</span></button>`).join('')}</div>
</div></div>`;

// --- Ví
OV.wallets = (o) => {
  const pr = periodRange('month', todayStr());
  const groups = S.WALLET_TYPES.map(([k, name]) => ({ k, name, list: S.wallets().filter((w) => S.wtype(w) === k) })).filter((g) => g.list.length);
  return `<div class="ovl page ${o.fresh ? 'enter' : ''}" data-o><div class="panel" data-scroll-key="ov-wallets">
  <div class="bar"><button class="ib" data-act="ov-close">←</button><h2>Nguồn tiền</h2><button class="tb" data-act="w-new">+ Thêm</button></div>
  <div class="body"><div class="card balance"><div class="sm" style="opacity:.85">Tổng số dư tất cả nguồn tiền</div><div class="big" style="margin:0">${money(S.totalBalance())}</div></div>
  ${groups.map((g) => `<div class="more-h" style="margin:4px 4px 6px"><b>${g.name}</b><span class="sm mut">${money(g.list.reduce((t, w) => t + S.walletBalance(w.id), 0))}</span></div>
    <div class="group">${g.list.map((w) => {
      const t = S.totals(S.transactions({ from: pr.from, to: pr.to, walletId: w.id }).filter((x) => x.type !== 'chuyen'));
      return `<button class="tx" data-act="w-edit" data-id="${w.id}"><span class="ico" style="background:var(--g-l)">${w.icon}</span><span class="sp"><b>${esc(w.name)}</b><div class="sm mut">Tháng này: <span class="thu">+${fmt(t.thu)}</span> · <span class="chi">-${fmt(t.chi)}</span></div></span><b>${money(S.walletBalance(w.id))}</b></button>`;
    }).join('')}</div>`).join('')}
  <div class="sm mut" style="text-align:center">Mỗi nguồn tiền có số dư và thu chi riêng. Khi thêm giao dịch, chọn nguồn tiền tương ứng.</div></div>
</div></div>`;
};

OV.walletedit = (o) => {
  const d = o.draft;
  return `<div class="ovl sheet ${o.fresh ? 'enter' : ''}" data-o><div class="backdrop" data-act="ov-close"></div><div class="panel">
    <h3>${o.editId ? 'Sửa nguồn tiền' : 'Thêm nguồn tiền'}</h3>
    <span class="lbl">Loại nguồn tiền</span><div class="pills">${S.WALLET_TYPES.map(([k, n, ic]) => `<button class="pill ${d.type === k ? 'on' : ''}" data-act="w-type" data-v="${k}">${ic} ${n}</button>`).join('')}</div>
    <span class="lbl">Tên (tự đặt)</span><input class="inp" data-f="name" value="${esc(d.name)}" placeholder="VD: Vietcombank, MoMo, Tiền mặt ví vợ" maxlength="40" />
    <span class="lbl">Biểu tượng</span><div class="emojis" style="grid-template-columns:repeat(7,1fr)">${S.WALLET_ICONS.map((e) => `<button class="${d.icon === e ? 'on' : ''}" data-act="w-icon" data-v="${e}">${e}</button>`).join('')}</div>
    <span class="lbl">Số dư ban đầu (₫)</span><input class="inp" data-f="balance0" inputmode="numeric" value="${d.balance0 ? fmt(d.balance0) : ''}" placeholder="0" />
    <div class="row">${o.editId ? `<button class="btn danger" data-act="w-del">Xóa</button>` : ''}<button class="btn sp" data-act="w-save">Lưu</button></div>
  </div></div>`;
};

// --- Danh mục
const EMOJIS = '🍜 🍕 🍔 🥗 🍺 ☕ 🛒 🧴 🚌 🚗 ⛽ 🏍️ ✈️ 🏠 💡 📱 💻 🎮 🎬 🎵 📚 🎓 👕 👟 💄 💅 💊 🩺 🏋️ 🐶 🐱 🎁 💍 👶 🍼 🧸 🔧 🧹 🧾 💰 🏆 📈 🏦 💳 🤝 💸 📦 ⭐'.split(' ');
OV.cats = (o) => {
  const type = o.type;
  const list = S.categories(type).filter((c) => !c.parentId);
  return `<div class="ovl page ${o.fresh ? 'enter' : ''}" data-o><div class="panel" data-scroll-key="ov-cats">
    <div class="bar"><button class="ib" data-act="ov-close">←</button><h2>Danh mục</h2><button class="tb" data-act="c-new" data-type="${type}">+ Thêm</button></div>
    <div class="body"><div class="seg ${type}"><button class="${type === 'chi' ? 'on' : ''}" data-act="c-tab" data-v="chi">Chi tiêu</button><button class="${type === 'thu' ? 'on' : ''}" data-act="c-tab" data-v="thu">Thu nhập</button></div>
    <div class="group">${list.map((p) => `<button class="tx" data-act="c-edit" data-id="${p.id}">${icoSpan(p)}<span class="sp b">${esc(p.name)}</span><span class="mut">›</span></button>` +
      S.children(p.id).map((k) => `<button class="tx" style="padding-left:40px" data-act="c-edit" data-id="${k.id}"><span class="ico" style="width:32px;height:32px;font-size:16px;background:${tint(k.color)}">${k.icon}</span><span class="sp">${esc(k.name)}</span><span class="mut">›</span></button>`).join('')).join('')}</div></div>
  </div></div>`;
};
OV.catedit = (o) => {
  const d = o.draft;
  const parents = S.categories(d.type).filter((c) => !c.parentId && c.id !== o.editId);
  const hasKids = o.editId && S.children(o.editId).length > 0;
  return `<div class="ovl sheet ${o.fresh ? 'enter' : ''}" data-o><div class="backdrop" data-act="ov-close"></div><div class="panel" data-scroll-key="ov-catedit">
    <h3>${o.editId ? 'Sửa danh mục' : 'Thêm danh mục'} ${d.type === 'chi' ? 'chi' : 'thu'}</h3>
    <span class="lbl">Tên danh mục</span><input class="inp" data-f="name" value="${esc(d.name)}" maxlength="40" placeholder="VD: Ăn vặt" />
    <span class="lbl">Biểu tượng</span><div class="emojis">${EMOJIS.map((e) => `<button class="${d.icon === e ? 'on' : ''}" data-act="c-icon" data-v="${e}">${e}</button>`).join('')}</div>
    ${hasKids ? '' : `<span class="lbl">Thuộc nhóm</span><select class="inp" data-f="parentId"><option value="">(Danh mục cha)</option>${parents.map((p) => `<option value="${p.id}" ${d.parentId === p.id ? 'selected' : ''}>${p.icon} ${esc(p.name)}</option>`).join('')}</select>`}
    ${d.parentId ? '' : `<span class="lbl">Màu</span><div class="colors">${S.PALETTE.map((c) => `<button style="background:${c}" class="${d.color === c ? 'on' : ''}" data-act="c-color" data-v="${c}"></button>`).join('')}</div>`}
    <div class="row">${o.editId ? `<button class="btn danger" data-act="c-del">Xóa</button>` : ''}<button class="btn sp" data-act="c-save">Lưu</button></div>
  </div></div>`;
};

// --- Ngân sách
OV.budgets = (o) => {
  const pr = periodRange('month', todayStr());
  const rows = budgetRows();
  return `<div class="ovl page ${o.fresh ? 'enter' : ''}" data-o><div class="panel" data-scroll-key="ov-budgets">
    <div class="bar"><button class="ib" data-act="ov-close">←</button><h2>Ngân sách</h2><button class="tb" data-act="b-new">+ Thêm</button></div>
    <div class="body"><div class="sm mut" style="margin:0 4px 10px">${pr.label} · hạn mức chi theo danh mục</div>
    ${rows ? `<div class="card">${rows}</div>` : `<div class="card empty"><span class="em">🎯</span>Chưa có ngân sách nào.<br>Đặt hạn mức để theo dõi mức chi tiêu mỗi tháng.</div>`}</div>
  </div></div>`;
};
OV.budgetedit = (o) => {
  const d = o.draft;
  const opts = S.categories('chi').map((c) => `<option value="${c.id}" ${d.categoryId === c.id ? 'selected' : ''}>${c.parentId ? '— ' : ''}${c.icon} ${esc(c.name)}</option>`).join('');
  return `<div class="ovl sheet ${o.fresh ? 'enter' : ''}" data-o><div class="backdrop" data-act="ov-close"></div><div class="panel">
    <h3>${o.editId ? 'Sửa ngân sách' : 'Thêm ngân sách'}</h3>
    <span class="lbl">Danh mục</span><select class="inp" data-f="categoryId"><option value="">Chọn danh mục…</option>${opts}</select>
    <span class="lbl">Hạn mức mỗi tháng (₫)</span><input class="inp" data-f="amount" inputmode="numeric" value="${d.amount ? fmt(d.amount) : ''}" placeholder="0" />
    <div class="row">${o.editId ? `<button class="btn danger" data-act="b-del">Xóa</button>` : ''}<button class="btn sp" data-act="b-save">Lưu</button></div>
  </div></div>`;
};

// --- Quét QR
OV.scan = (o) => `<div class="ovl page ${o.fresh ? 'enter' : ''}" data-o><div class="panel scanpanel" data-scroll-key="ov-scan">
  <div class="bar" style="background:transparent;border:0"><button class="ib" style="color:#fff" data-act="ov-close">←</button><h2 style="color:#fff">Quét mã thanh toán</h2><span style="width:42px"></span></div>
  <div class="scanbox"><video id="scanv" muted playsinline autoplay></video><div class="frame"></div></div>
  <div class="scanmsg">${o.err ? esc(o.err) : 'Đưa mã QR ngân hàng (VietQR) vào khung — tự điền số tiền, quán và danh mục'}</div>
  <div class="foot" style="background:none"><label class="btn out full">🖼️ Chọn ảnh có mã QR<input id="qrfile" type="file" accept="image/*" hidden></label></div>
</div></div>`;

// --- Quán quen
OV.merchants = (o) => {
  const list = S.merchants();
  return `<div class="ovl page ${o.fresh ? 'enter' : ''}" data-o><div class="panel" data-scroll-key="ov-merchants">
    <div class="bar"><button class="ib" data-act="ov-close">←</button><h2>Quán quen</h2><span style="width:42px"></span></div>
    <div class="body"><div class="sm mut" style="margin:0 4px 10px">Quán được lưu khi bạn nhập tên quán lúc ghi giao dịch hoặc quét QR. Lần sau quét/chọn quán, app tự điền danh mục và ví.</div>
    ${list.length ? `<div class="group">${list.map((m) => {
      const st = S.merchantStats(m.id);
      const c = S.catById(m.categoryId);
      return `<button class="tx" data-act="m-edit" data-id="${m.id}">${icoSpan(c || { icon: '🏪', color: '#94a3b8' })}<span class="sp"><b class="ell">${esc(m.name)}</b><div class="sm mut ell">${c ? esc(c.name) + ' · ' : ''}${st.count} lần</div></span><b class="chi">${fmt(st.total)}</b></button>`;
    }).join('')}</div>` : `<div class="card empty"><span class="em">🏪</span>Chưa có quán quen nào.<br>Nhập tên quán khi thêm giao dịch chi tiêu để lưu.</div>`}</div>
  </div></div>`;
};
OV.merchantedit = (o) => {
  const d = o.draft;
  const opts = S.categories('chi').map((c) => `<option value="${c.id}" ${d.categoryId === c.id ? 'selected' : ''}>${c.parentId ? '— ' : ''}${c.icon} ${esc(c.name)}</option>`).join('');
  return `<div class="ovl sheet ${o.fresh ? 'enter' : ''}" data-o><div class="backdrop" data-act="ov-close"></div><div class="panel">
    <h3>Sửa quán quen</h3>
    <span class="lbl">Tên quán</span><input class="inp" data-f="name" value="${esc(d.name)}" maxlength="60" />
    <span class="lbl">Danh mục mặc định</span><select class="inp" data-f="categoryId"><option value="">(Không đặt)</option>${opts}</select>
    <div class="row"><button class="btn danger" data-act="m-del">Xóa</button><button class="btn sp" data-act="m-save">Lưu</button></div>
  </div></div>`;
};

// --- Chi tiết một ngày (từ lịch)
OV.day = (o) => {
  const txs = S.transactions({ from: o.date, to: o.date });
  const t = S.totals(txs);
  return `<div class="ovl page ${o.fresh ? 'enter' : ''}" data-o><div class="panel" data-scroll-key="ov-day">
    <div class="bar"><button class="ib" data-act="ov-close">←</button><h2>${dayLabel(o.date)} · ${dmy(o.date).slice(0, 5)}</h2><span style="width:42px"></span></div>
    <div class="body"><div class="sum3"><div><small>Thu</small><b class="thu">${fmt(t.thu)}</b></div><div><small>Chi</small><b class="chi">${fmt(t.chi)}</b></div><div><small>Chênh lệch</small><b class="${t.net < 0 ? 'chi' : 'thu'}">${fmt(t.net)}</b></div></div>
    ${txs.length ? `<div class="group">${txs.map(txRow).join('')}</div>` : `<div class="card empty"><span class="em">🗓️</span>Ngày này chưa có giao dịch</div>`}</div>
    <div class="foot"><button class="btn" data-act="day-add" data-d="${o.date}">+ Thêm giao dịch ngày này</button></div>
  </div></div>`;
};

// --- Chi tiết danh mục trong báo cáo
OV.catdetail = (o) => {
  const c = S.catById(o.catId);
  const txs = S.transactions({ from: o.from, to: o.to, type: o.type, walletId: o.wallet || undefined, catId: o.catId === 'none' ? undefined : o.catId });
  const sum = txs.reduce((s, x) => s + x.amount, 0);
  const kids = S.byCategory(txs, o.type)[0]?.kids || [];
  return `<div class="ovl page ${o.fresh ? 'enter' : ''}" data-o><div class="panel" data-scroll-key="ov-catdetail">
    <div class="bar"><button class="ib" data-act="ov-close">←</button><h2>${esc(c ? c.name : 'Chưa phân loại')}</h2><span style="width:42px"></span></div>
    <div class="body"><div class="card"><div class="sm mut">${dmy(o.from)} - ${dmy(o.to)}</div><div style="font-size:24px;font-weight:700" class="${o.type === 'chi' ? 'chi' : 'thu'}">${money(sum)}</div>
      ${kids.length ? `<div style="margin-top:8px">${kids.map((k) => `<div class="row sm" style="padding:3px 0"><span>${k.icon}</span><span class="sp">${esc(k.name)}</span><b>${fmt(k.amount)}</b></div>`).join('')}</div>` : ''}</div>
    <div class="group">${txs.map(txRow).join('')}</div></div>
  </div></div>`;
};

OV.confirm = (o) => `<div class="ovl sheet ${o.fresh ? 'enter' : ''}" data-o><div class="backdrop" data-act="cf-no"></div><div class="panel">
  <h3 style="font-weight:600;font-size:16px">${o.msg}</h3>
  <div class="row"><button class="btn out sp" data-act="cf-no">Hủy</button><button class="btn sp ${o.danger ? 'danger' : ''}" style="${o.danger ? 'background:var(--red);color:#fff' : ''}" data-act="cf-yes">${o.ok}</button></div>
</div></div>`;

// --- Đăng nhập
OV.login = (o) => {
  const d = o.draft;
  const tabs = [['phone', 'Số điện thoại'], ['email', 'Email']];
  let form;
  if (d.tab === 'phone') {
    form = d.step === 1
      ? `<span class="lbl">Số điện thoại</span><input class="inp" data-f="phone" type="tel" inputmode="tel" placeholder="0912 345 678" value="${esc(d.phone)}" autocomplete="tel" />
         <button class="btn full" data-act="phone-send" ${d.busy ? 'disabled' : ''}>${d.busy ? '<span class="spin"></span>' : 'Gửi mã xác minh'}</button>`
      : `<div class="sm mut" style="margin:0 2px 8px">Mã gồm 6 số đã gửi tới <b>${esc(toE164(d.phone) || d.phone)}</b></div>
         <input class="inp" data-f="code" inputmode="numeric" maxlength="6" placeholder="••••••" style="text-align:center;font-size:22px;letter-spacing:6px" value="${esc(d.code)}" autocomplete="one-time-code" />
         <button class="btn full" data-act="phone-confirm" ${d.busy ? 'disabled' : ''}>${d.busy ? '<span class="spin"></span>' : 'Xác nhận'}</button>
         <div class="row" style="justify-content:center;margin-top:10px"><button class="link sm" data-act="phone-back">Đổi số / gửi lại mã</button></div>`;
  } else {
    form = `<span class="lbl">Email</span><input class="inp" data-f="email" type="email" inputmode="email" placeholder="ten@gmail.com" value="${esc(d.email)}" autocomplete="email" />
      <span class="lbl">Mật khẩu</span><input class="inp" data-f="pass" type="password" placeholder="Ít nhất 6 ký tự" value="${esc(d.pass)}" autocomplete="current-password" />
      <div class="row"><button class="btn sp" data-act="email-login" ${d.busy ? 'disabled' : ''}>${d.busy ? '<span class="spin"></span>' : 'Đăng nhập'}</button><button class="btn sec sp" data-act="email-register" ${d.busy ? 'disabled' : ''}>Đăng ký</button></div>
      <div class="row" style="justify-content:center;margin-top:10px"><button class="link sm" data-act="email-reset">Quên mật khẩu?</button></div>`;
  }
  return `<div class="ovl page ${o.fresh ? 'enter' : ''}" data-o><div class="panel" data-scroll-key="ov-login">
    <div class="bar"><button class="ib" data-act="ov-close">←</button><h2>Đăng nhập</h2><span style="width:42px"></span></div>
    <div class="body">
      <div class="card" style="text-align:center"><div style="font-size:40px">☁️</div><b>Sao lưu & đồng bộ dữ liệu</b><div class="sm mut">Đăng nhập để không mất dữ liệu khi đổi máy</div></div>
      ${!isConfigured() ? `<div class="warn">Chưa cấu hình Firebase. Mở <b>src/firebase-config.js</b>, dán cấu hình rồi build lại (xem SETUP.md).</div>` : ''}
      <button class="btn gbtn full" data-act="login-google" ${d.busy ? 'disabled' : ''}><b style="color:#4285f4;font-size:18px">G</b> Tiếp tục với Google / Gmail</button>
      <div class="or">hoặc</div>
      <div class="seg">${tabs.map(([k, n]) => `<button class="${d.tab === k ? 'on' : ''}" data-act="login-tab" data-v="${k}">${n}</button>`).join('')}</div>
      ${d.err ? `<div class="err">${esc(d.err)}</div>` : ''}${d.msg ? `<div class="sm thu" style="margin:0 2px 8px">${esc(d.msg)}</div>` : ''}
      ${form}
    </div></div></div>`;
};

// --- Xuất dữ liệu
function exportRange(o) {
  const t = todayStr();
  const d = parseYmd(t);
  const y = d.getFullYear(), m = d.getMonth();
  switch (o.draft.range) {
    case 'lastmonth': return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) };
    case 'quarter': return { from: ymd(new Date(y, m - 2, 1)), to: t };
    case 'year': return { from: `${y}-01-01`, to: `${y}-12-31` };
    case 'all': {
      const all = S.transactions();
      return { from: all.length ? all[all.length - 1].date : t, to: t };
    }
    case 'custom': return { from: o.draft.from, to: o.draft.to };
    default: return { from: monthStart(y, m), to: monthEnd(y, m) };
  }
}
OV.export = (o) => {
  const d = o.draft;
  const r = exportRange(o);
  const txs = S.transactions({ from: r.from, to: r.to, walletId: d.wallet || undefined });
  const tt = S.totals(txs);
  const ranges = [['month', 'Tháng này'], ['lastmonth', 'Tháng trước'], ['quarter', '3 tháng'], ['year', 'Năm nay'], ['all', 'Tất cả'], ['custom', 'Tùy chọn']];
  const chk = (k, label) => `<button class="chk ${d.fmts[k] ? 'on' : ''}" data-act="x-fmt" data-v="${k}"><i>${d.fmts[k] ? '✓' : ''}</i>${label}</button>`;
  return `<div class="ovl page ${o.fresh ? 'enter' : ''}" data-o><div class="panel" data-scroll-key="ov-export">
    <div class="bar"><button class="ib" data-act="ov-close">←</button><h2>Xuất dữ liệu</h2><span style="width:42px"></span></div>
    <div class="body">
      <span class="lbl">Khoảng thời gian</span>
      <div class="pills" style="flex-wrap:wrap">${ranges.map(([k, n]) => `<button class="pill ${d.range === k ? 'on' : ''}" data-act="x-range" data-v="${k}">${n}</button>`).join('')}</div>
      ${d.range === 'custom' ? `<div class="fg"><div class="field"><span class="lb">Từ ngày</span><span class="v"><input type="date" data-f="from" value="${d.from}" /></span></div><div class="field"><span class="lb">Đến ngày</span><span class="v"><input type="date" data-f="to" value="${d.to}" /></span></div></div>` : ''}
      <div class="card"><div class="sm mut">${dmy(r.from)} → ${dmy(r.to)}</div><div class="row" style="margin-top:4px"><b class="sp">${txs.length} giao dịch</b><span class="thu b">+${fmt(tt.thu)}</span><span class="chi b">-${fmt(tt.chi)}</span></div></div>
      ${S.wallets().length > 1 ? `<span class="lbl">Nguồn tiền</span><div class="pills"><button class="pill ${!d.wallet ? 'on' : ''}" data-act="x-wallet" data-v="">Tất cả</button>${S.wallets().map((w) => `<button class="pill ${d.wallet === w.id ? 'on' : ''}" data-act="x-wallet" data-v="${w.id}">${w.icon} ${esc(w.name)}</button>`).join('')}</div>` : ''}
      <span class="lbl">Định dạng file</span>
      <div class="fg">${chk('pdf', '📄 PDF (báo cáo để đọc / in)')}${chk('xlsx', '📊 Excel (.xlsx, để tính toán)')}</div>
      ${d.err ? `<div class="err">${esc(d.err)}</div>` : ''}
    </div>
    <div class="foot"><button class="btn full" data-act="x-save" ${d.busy ? 'disabled' : ''}>${d.busy ? '<span class="spin"></span> Đang tạo file…' : native ? '💾 Lưu file về điện thoại' : '💾 Tải file về'}</button></div>
  </div></div>`;
};

// ----------------------------------------------------------------- Render
let scrolls = {};
function saveScroll() {
  document.querySelectorAll('[data-scroll-key]').forEach((el) => (scrolls[el.dataset.scrollKey] = el.scrollTop));
}
function restoreScroll() {
  document.querySelectorAll('[data-scroll-key]').forEach((el) => {
    const v = scrolls[el.dataset.scrollKey];
    if (v) el.scrollTop = v;
  });
}
function renderMain() {
  $('#main').innerHTML = screens[ui.tab]();
  document.querySelectorAll('#nav button[data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === ui.tab));
}
function render() {
  saveScroll();
  renderMain();
  $('#ov').innerHTML = ov.map((o, i) => OV[o.name](o).replace('data-o', `data-o="${i}"`)).join('');
  ov.forEach((o) => (o.fresh = false));
  restoreScroll();
  afterRender();
}
function afterRender() {
  const sc = ov.find((x) => x.name === 'scan');
  if (!sc) return stopScan();
  reattach($('#scanv'));
  if (top() === sc && !sc.started) {
    sc.started = true;
    startScan($('#scanv'), onQr).catch((e) => {
      sc.err = 'Không mở được camera (' + (e.message || e) + '). Bạn vẫn có thể chọn ảnh có mã QR.';
      const el = document.querySelector('.scanmsg');
      if (el) el.textContent = sc.err; // không render lại để khỏi mất ô chọn ảnh đang mở
    });
  }
}
/** Cập nhật nền mà không phá ô đang nhập. */
function softRender() {
  const a = document.activeElement;
  if (a && a.matches && a.matches('input, select') && $('#ov').contains(a)) {
    saveScroll();
    renderMain();
    restoreScroll();
  } else render();
}

// ---------------------------------------------------------------- Hành động
function openTx(id, date) {
  const t = id ? S.find('t', id) : null;
  const draft = t ? { ...t, merchant: t.merchantId ? S.merchantById(t.merchantId)?.name || '' : '', merchantKey: null } : S.newTx('chi');
  if (date) draft.date = date;
  openOv({ name: 'tx', kind: 'page', editId: id || null, draft });
}
function onQr(text) {
  const q = parseEmv(text);
  if (!q) {
    if (Date.now() - (onQr.last || 0) > 2500) {
      onQr.last = Date.now();
      toast('Mã này không phải mã thanh toán VietQR');
    }
    return false;
  }
  stopScan();
  handleQr(q);
  return true;
}
function handleQr(q) {
  const known = S.merchantByKey(q.key);
  const d = S.newTx('chi');
  d.amount = q.amount;
  d.note = q.note && !/^chuyen ?(tien|khoan)$/i.test(S.normName(q.note)) ? q.note : '';
  d.merchantKey = q.key;
  d.merchant = known ? known.name : q.name || '';
  d.qrInfo = q.info;
  if (known) {
    const c = known.categoryId && S.catById(known.categoryId);
    if (c && !c.deleted) d.categoryId = c.id;
    const w = known.walletId && S.walletById(known.walletId);
    if (w && !w.deleted) d.walletId = w.id;
  }
  ov = ov.filter((o) => o.name !== 'scan' && !(o.name === 'tx' && !o.editId));
  openOv({ name: 'tx', kind: 'page', editId: null, draft: d });
  toast(known ? '🏪 Quán quen: ' + known.name : 'Quán mới — đặt tên quán để lần sau tự điền');
  setTimeout(() => !d.amount && $('#amt')?.focus(), 80);
}
function saveMerchant(d) {
  const name = d.merchant.trim();
  const nk = 'n:' + S.normName(name);
  let m = d.merchantKey ? S.merchantByKey(d.merchantKey) : null;
  if (!m) m = S.merchantByKey(nk) || S.merchants().find((x) => S.normName(x.name) === S.normName(name));
  const keys = [...new Set([...(m?.keys || []), d.merchantKey, nk].filter(Boolean))];
  const rec = { name, keys, categoryId: d.categoryId || null, walletId: d.walletId };
  if (m) return S.save('m', { id: m.id, ...rec });
  return S.save('m', { id: 'm_' + keys[0].replace(/[^A-Za-z0-9]+/g, '_').slice(0, 60), ...rec });
}
function resetDraftCat(d) {
  const c = S.catById(d.categoryId);
  if (d.type === 'chuyen' || (c && c.type !== d.type)) d.categoryId = null;
}
function txSave(again) {
  const o = top();
  const d = o.draft;
  if (!d.amount) return toast('Hãy nhập số tiền');
  if (d.type !== 'chuyen' && !d.categoryId) return toast('Hãy chọn danh mục');
  if (!d.walletId) return toast('Hãy chọn ví');
  if (d.type === 'chuyen') {
    if (!d.toWalletId) return toast('Hãy chọn ví nhận');
    if (d.toWalletId === d.walletId) return toast('Hai ví phải khác nhau');
  }
  if (!d.date) return toast('Hãy chọn ngày');
  const rec = { ...d };
  delete rec.merchant; delete rec.merchantKey; delete rec.qrInfo;
  if (d.type === 'chuyen') rec.categoryId = null;
  else rec.toWalletId = null;
  rec.merchantId = d.type === 'chi' && (d.merchant || '').trim() ? saveMerchant(d).id : null;
  if (o.editId) rec.id = o.editId;
  S.save('t', rec);
  S.get().meta.lastWallet = d.walletId;
  if (again) {
    o.draft = { ...S.newTx(d.type), walletId: d.walletId, date: d.date, categoryId: d.categoryId, toWalletId: d.toWalletId };
    o.editId = null;
    toast('Đã lưu ✓ — nhập tiếp giao dịch mới');
    render();
    setTimeout(() => $('#amt')?.focus(), 50);
  } else {
    toast('Đã lưu giao dịch ✓');
    closeOv();
  }
}

function usedCat(id) {
  return S.alive(S.get().transactions).some((t) => t.categoryId === id) || S.alive(S.get().budgets).some((b) => b.categoryId === id);
}

const ACT = {
  tab: (el) => {
    ui.tab = el.dataset.v;
    ov = [];
    render();
    $('#main').scrollTop = 0;
  },
  add: () => openTx(null),
  'tx-edit': (el) => openTx(el.dataset.id),
  'scan-open': () => openOv({ name: 'scan', kind: 'page' }),
  day: (el) => openOv({ name: 'day', kind: 'page', date: el.dataset.d }),
  'day-add': (el) => {
    const date = el.dataset.d;
    ov = ov.filter((o) => o.name !== 'day');
    openTx(null, date);
  },
  'm-pick': (el) => {
    const m = S.merchantById(el.dataset.id);
    const d = top().draft;
    d.merchant = m.name;
    d.merchantKey = null;
    const c = m.categoryId && S.catById(m.categoryId);
    if (c && !c.deleted) d.categoryId = c.id;
    const w = m.walletId && S.walletById(m.walletId);
    if (w && !w.deleted) d.walletId = w.id;
    render();
  },
  'm-edit': (el) => openOv({ name: 'merchantedit', kind: 'sheet', editId: el.dataset.id, draft: { ...S.merchantById(el.dataset.id) } }),
  'm-save': () => {
    const o = top();
    if (!o.draft.name.trim()) return toast('Hãy nhập tên quán');
    S.save('m', { id: o.editId, name: o.draft.name.trim(), categoryId: o.draft.categoryId || null });
    closeOv();
  },
  'm-del': async () => {
    const o = top();
    if (await ask('Xóa quán này khỏi danh sách quán quen?<br><span class="sm mut" style="font-weight:400">Các giao dịch cũ vẫn giữ nguyên.</span>', { ok: 'Xóa', danger: true })) {
      S.remove('m', o.editId);
      ov.pop();
      closeOv();
    }
  },
  'ov-close': () => closeOv(),
  open: (el) => {
    const v = el.dataset.v;
    if (v === 'wallets') openOv({ name: 'wallets', kind: 'page' });
    else if (v === 'cats') openOv({ name: 'cats', kind: 'page', type: 'chi' });
    else if (v === 'budgets') openOv({ name: 'budgets', kind: 'page' });
    else if (v === 'merchants') openOv({ name: 'merchants', kind: 'page' });
    else if (v === 'login') {
      if (top()?.name === 'export') ov.pop();
      openOv({ name: 'login', kind: 'page', draft: { tab: 'phone', step: 1, phone: '', code: '', email: '', pass: '', err: '', msg: '', busy: false } });
    } else if (v === 'export') {
      const t = todayStr();
      openOv({ name: 'export', kind: 'page', draft: { wallet: '', range: 'month', from: monthStart(parseYmd(t).getFullYear(), parseYmd(t).getMonth()), to: t, fmts: { pdf: true, xlsx: true }, busy: false, err: '' } });
    }
  },
  // giao dịch
  'tx-type': (el) => {
    const d = top().draft;
    d.type = el.dataset.v;
    resetDraftCat(d);
    render();
  },
  'amt-add': (el) => {
    const d = top().draft;
    const v = el.dataset.v;
    if (v === 'clear') d.amount = 0;
    else if (v === '000') d.amount = d.amount * 1000;
    else d.amount += parseInt(v, 10);
    render();
  },
  'date-set': (el) => {
    top().draft.date = addDays(todayStr(), parseInt(el.dataset.v, 10));
    render();
  },
  'pick-cat': () => openOv({ name: 'catpick', kind: 'sheet', type: top().draft.type }),
  'set-cat': (el) => {
    ov.pop();
    top().draft.categoryId = el.dataset.id;
    render();
  },
  'pick-wallet': (el) => openOv({ name: 'walletpick', kind: 'sheet', field: el.dataset.w }),
  'set-wallet': (el) => {
    const f = top().field;
    ov.pop();
    top().draft[f] = el.dataset.id;
    render();
  },
  'tx-save': () => txSave(false),
  'tx-save-more': () => txSave(true),
  'tx-del': async () => {
    const o = top();
    if (await ask('Xóa giao dịch này?', { ok: 'Xóa', danger: true })) {
      S.remove('t', o.editId);
      ov.pop();
      closeOv();
      toast('Đã xóa giao dịch');
    }
  },
  'cf-yes': () => {
    const o = ov.pop();
    render();
    o.resolve(true);
  },
  'cf-no': () => {
    const o = ov.pop();
    render();
    o.resolve(false);
  },
  // sổ giao dịch
  'l-prev': () => ((ui.ledger.ref = shiftPeriod('month', ui.ledger.ref, -1)), render()),
  'l-next': () => ((ui.ledger.ref = shiftPeriod('month', ui.ledger.ref, 1)), render()),
  'l-type': (el) => ((ui.ledger.type = el.dataset.v), render()),
  'l-wallet': (el) => ((ui.ledger.wallet = el.dataset.v), render()),
  // báo cáo
  'r-kind': (el) => ((ui.report.kind = el.dataset.v), render()),
  'r-prev': () => ((ui.report.ref = shiftPeriod(ui.report.kind, ui.report.ref, -1)), render()),
  'r-next': () => ((ui.report.ref = shiftPeriod(ui.report.kind, ui.report.ref, 1)), render()),
  'r-wallet': (el) => ((ui.report.wallet = el.dataset.v), render()),
  'r-type': (el) => ((ui.report.type = el.dataset.v), render()),
  'r-cat': (el) => {
    const pr = periodRange(ui.report.kind, ui.report.ref);
    openOv({ name: 'catdetail', kind: 'page', catId: el.dataset.id, type: ui.report.type, from: pr.from, to: pr.to, wallet: ui.report.wallet });
  },
  // ví
  'w-new': () => openOv({ name: 'walletedit', kind: 'sheet', editId: null, draft: { name: '', type: 'bank', icon: '🏦', balance0: 0 } }),
  'w-edit': (el) => openOv({ name: 'walletedit', kind: 'sheet', editId: el.dataset.id, draft: { ...S.walletById(el.dataset.id), type: S.wtype(S.walletById(el.dataset.id)) } }),
  'w-type': (el) => {
    const d = top().draft;
    const old = S.WALLET_TYPES.find((t) => t[0] === d.type);
    const nw = S.WALLET_TYPES.find((t) => t[0] === el.dataset.v);
    d.type = nw[0];
    if (!d.icon || (old && d.icon === old[2])) d.icon = nw[2];
    render();
  },
  'w-icon': (el) => ((top().draft.icon = el.dataset.v), render()),
  'w-save': () => {
    const o = top();
    const d = o.draft;
    if (!d.name.trim()) return toast('Hãy nhập tên nguồn tiền');
    S.save('w', { ...d, name: d.name.trim(), id: o.editId || undefined });
    closeOv();
  },
  'w-del': async () => {
    const o = top();
    if (S.wallets().length < 2) return toast('Cần giữ lại ít nhất một ví');
    const used = S.alive(S.get().transactions).some((t) => t.walletId === o.editId || t.toWalletId === o.editId);
    if (used) return toast('Ví đã có giao dịch nên không thể xóa');
    if (await ask('Xóa ví này?', { ok: 'Xóa', danger: true })) {
      S.remove('w', o.editId);
      ov.pop();
      closeOv();
    }
  },
  // danh mục
  'c-tab': (el) => ((top().type = el.dataset.v), render()),
  'c-new': (el) => {
    const type = el.dataset.type || 'chi';
    openOv({ name: 'catedit', kind: 'sheet', editId: null, draft: { name: '', icon: '⭐', type, parentId: '', color: S.PALETTE[Math.floor(Math.random() * S.PALETTE.length)], order: 999 } });
  },
  'c-edit': (el) => openOv({ name: 'catedit', kind: 'sheet', editId: el.dataset.id, draft: { ...S.catById(el.dataset.id), parentId: S.catById(el.dataset.id).parentId || '' } }),
  'c-icon': (el) => ((top().draft.icon = el.dataset.v), render()),
  'c-color': (el) => ((top().draft.color = el.dataset.v), render()),
  'c-save': () => {
    const o = top();
    const d = { ...o.draft };
    if (!d.name.trim()) return toast('Hãy nhập tên danh mục');
    d.name = d.name.trim();
    d.parentId = d.parentId || null;
    if (d.parentId) d.color = S.catById(d.parentId).color;
    const rec = S.save('c', { ...d, id: o.editId || undefined });
    if (!d.parentId) S.children(rec.id).forEach((k) => S.save('c', { id: k.id, color: d.color }));
    // nếu đang ở bộ chọn danh mục của giao dịch → chọn luôn
    const below = ov[ov.length - 2];
    if (below && below.name === 'catpick' && !o.editId) {
      ov.pop();
      ov.pop();
      top().draft.categoryId = rec.id;
      render();
    } else closeOv();
  },
  'c-del': async () => {
    const o = top();
    if (S.children(o.editId).length) return toast('Hãy xóa hoặc chuyển các danh mục con trước');
    if (usedCat(o.editId)) return toast('Danh mục đã có giao dịch/ngân sách nên không thể xóa');
    if (await ask('Xóa danh mục này?', { ok: 'Xóa', danger: true })) {
      S.remove('c', o.editId);
      ov.pop();
      closeOv();
    }
  },
  // ngân sách
  'b-new': () => openOv({ name: 'budgetedit', kind: 'sheet', editId: null, draft: { categoryId: '', amount: 0 } }),
  'b-edit': (el) => openOv({ name: 'budgetedit', kind: 'sheet', editId: el.dataset.id, draft: { ...S.find('b', el.dataset.id) } }),
  'b-save': () => {
    const o = top();
    const d = o.draft;
    if (!d.categoryId) return toast('Hãy chọn danh mục');
    if (!d.amount) return toast('Hãy nhập hạn mức');
    const dup = S.alive(S.get().budgets).find((b) => b.categoryId === d.categoryId && b.id !== o.editId);
    if (dup) return toast('Danh mục này đã có ngân sách');
    S.save('b', { ...d, id: o.editId || undefined });
    closeOv();
  },
  'b-del': async () => {
    const o = top();
    if (await ask('Xóa ngân sách này?', { ok: 'Xóa', danger: true })) {
      S.remove('b', o.editId);
      ov.pop();
      closeOv();
    }
  },
  // tài khoản
  sync: async () => {
    if (!ui.user) return;
    const ok = await syncNow();
    toast(ok ? 'Đã sao lưu lên tài khoản ✓' : sync.error ? sync.error : 'Đang đồng bộ…');
  },
  logout: async () => {
    if (!(await ask('Đăng xuất khỏi tài khoản?<br><span class="sm mut" style="font-weight:400">Dữ liệu được sao lưu lên đám mây trước, sau đó xóa khỏi máy này. Đăng nhập lại để lấy về.</span>', { ok: 'Đăng xuất' }))) return;
    await syncNow();
    if (sync.status === 'error' || Object.keys(S.get().dirty).length) {
      if (!(await ask('Chưa sao lưu được toàn bộ dữ liệu. Đăng xuất bây giờ sẽ <b>mất</b> dữ liệu chưa sao lưu. Vẫn đăng xuất?', { ok: 'Vẫn đăng xuất', danger: true }))) return;
    }
    try { await A.logout(); } catch (e) { /* ignore */ }
    S.resetAll();
    await attachUser(null);
    toast('Đã đăng xuất');
  },
  // đăng nhập
  'login-tab': (el) => { const d = top().draft; d.tab = el.dataset.v; d.err = ''; d.msg = ''; render(); },
  'login-google': () => loginRun(() => A.loginGoogle()),
  'phone-send': async () => {
    const d = top().draft;
    const p = toE164(d.phone);
    if (!p) return ((d.err = 'Số điện thoại không hợp lệ. VD: 0912345678'), render());
    d.busy = true; d.err = ''; render();
    try {
      top().session = await A.startPhone(p);
      d.step = 2; d.msg = 'Đã gửi mã SMS.';
    } catch (e) { d.err = A.authError(e); }
    d.busy = false; render();
  },
  'phone-back': () => { const d = top().draft; d.step = 1; d.code = ''; d.err = ''; d.msg = ''; render(); },
  'phone-confirm': () => {
    const o = top();
    if (!/^\d{6}$/.test(o.draft.code.trim())) return ((o.draft.err = 'Nhập đủ 6 số của mã xác minh.'), render());
    return loginRun(() => o.session.confirm(o.draft.code.trim()));
  },
  'email-login': () => {
    const d = top().draft;
    if (!isEmail(d.email) || !d.pass) return ((d.err = 'Nhập email và mật khẩu.'), render());
    return loginRun(() => A.loginEmail(d.email, d.pass));
  },
  'email-register': () => {
    const d = top().draft;
    if (!isEmail(d.email) || d.pass.length < 6) return ((d.err = 'Nhập email hợp lệ và mật khẩu ≥ 6 ký tự.'), render());
    return loginRun(() => A.registerEmail(d.email, d.pass));
  },
  'email-reset': async () => {
    const d = top().draft;
    if (!isEmail(d.email)) return ((d.err = 'Nhập email để nhận link đặt lại mật khẩu.'), render());
    try { await A.resetPassword(d.email); d.err = ''; d.msg = 'Đã gửi link đặt lại mật khẩu tới email của bạn.'; } catch (e) { d.err = A.authError(e); d.msg = ''; }
    render();
  },
  // xuất
  'x-range': (el) => ((top().draft.range = el.dataset.v), render()),
  'x-wallet': (el) => ((top().draft.wallet = el.dataset.v), render()),
  'x-fmt': (el) => { const f = top().draft.fmts; f[el.dataset.v] = !f[el.dataset.v]; render(); },
  'x-save': () => exportRun(),
};

async function loginRun(fn) {
  const o = top();
  const d = o.draft;
  d.busy = true; d.err = ''; render();
  try {
    await fn();
    toast('Đăng nhập thành công ✓');
    const i = ov.indexOf(o);
    if (i >= 0) ov.splice(i, 1);
    render();
    return;
  } catch (e) {
    d.err = A.authError(e);
  }
  d.busy = false;
  render();
}

async function exportRun() {
  const o = top();
  const d = o.draft;
  const kinds = Object.keys(d.fmts).filter((k) => d.fmts[k]);
  d.err = '';
  if (!kinds.length) return ((d.err = 'Hãy chọn ít nhất một định dạng file.'), render());
  const r = exportRange(o);
  if (!r.from || !r.to || r.from > r.to) return ((d.err = 'Khoảng ngày không hợp lệ.'), render());
  d.busy = true;
  render();
  try {
    const X = await import('./export.js');
    const rep = X.buildReport(r.from, r.to, d.wallet || undefined);
    if (!rep.count && !(await ask('Khoảng thời gian này chưa có giao dịch. Vẫn xuất file?', { ok: 'Vẫn xuất' }))) throw new Error('__cancel');
    const files = await X.buildFiles(rep, kinds, ui.user ? A.userLabel(ui.user) : '');
    await X.saveFiles(files);
    toast(native ? 'Đã tạo file ✓' : 'Đã tải file về ✓');
  } catch (e) {
    if (e.message !== '__cancel' && !/cancel|dismiss/i.test(e.message || '')) {
      console.warn(e);
      d.err = 'Không tạo được file: ' + (e.message || e);
    }
  }
  d.busy = false;
  if (ov.includes(o)) render();
}
// ----------------------------------------------------------- Sự kiện chung
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACT[el.dataset.act];
  if (fn) {
    e.preventDefault();
    Promise.resolve(fn(el, e)).catch((err) => {
      console.error(err);
      toast(String(err?.message || err));
    });
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'lq') {
    ui.ledger.q = t.value;
    $('#llist').innerHTML = ledgerList();
    return;
  }
  const f = t.dataset.f;
  if (!f) return;
  const o = ov[parseInt(t.closest('[data-o]')?.dataset.o ?? '-1', 10)];
  if (!o || !o.draft) return;
  if (f === 'amount' || f === 'balance0') {
    const n = parseMoney(t.value);
    o.draft[f] = n;
    t.value = n ? fmt(n) : '';
    try { t.setSelectionRange(t.value.length, t.value.length); } catch (_) { /* ignore */ }
    return;
  }
  o.draft[f] = t.value;
  if (f === 'parentId' && o.name === 'catedit') render();
  if (f === 'date' || f === 'from' || f === 'to') { if (o.name === 'export') render(); }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'qrfile') {
    const f = t.files && t.files[0];
    if (!f) return;
    toast('Đang đọc mã QR…');
    decodeFile(f)
      .then((text) => {
        const q = text && parseEmv(text);
        if (q) { stopScan(); handleQr(q); }
        else toast(text ? 'Mã này không phải mã thanh toán VietQR' : 'Không tìm thấy mã QR trong ảnh');
      })
      .catch(() => toast('Không đọc được ảnh này'));
    t.value = '';
    return;
  }
  if (t.dataset.f === 'merchant') {
    const o = ov[parseInt(t.closest('[data-o]')?.dataset.o ?? '-1', 10)];
    const m = o?.draft && S.merchants().find((x) => S.normName(x.name) === S.normName(t.value));
    if (m && !o.draft.categoryId && m.categoryId && S.catById(m.categoryId) && !S.catById(m.categoryId).deleted) {
      o.draft.categoryId = m.categoryId;
      render();
    }
    return;
  }
  if (t.tagName === 'SELECT' && t.dataset.f) {
    const o = ov[parseInt(t.closest('[data-o]')?.dataset.o ?? '-1', 10)];
    if (o?.draft) {
      o.draft[t.dataset.f] = t.value;
      if (t.dataset.f === 'parentId') render();
    }
  }
});

// ------------------------------------------------------------------ Khởi động
S.onChange(softRender);
onSync(softRender);
render();

(async () => {
  if (native) {
    try {
      const { App } = await import('@capacitor/app');
      App.addListener('backButton', () => {
        if (ov.length) {
          const o = top();
          if (o.name === 'confirm') ACT['cf-no']();
          else closeOv();
        } else if (ui.tab !== 'home') ACT.tab({ dataset: { v: 'home' } });
        else App.exitApp();
      });
    } catch (e) { /* ignore */ }
  }
  try {
    await A.watchUser(async (u) => {
      ui.user = u;
      softRender();
      await attachUser(u);
    });
  } catch (e) {
    console.warn('auth init failed', e);
  }
})();

window.__stc = { S, ui, get ov() { return ov; }, ACT };
