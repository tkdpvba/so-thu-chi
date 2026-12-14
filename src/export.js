import { Capacitor } from '@capacitor/core';
import * as S from './store.js';
import { dmy, fmt, money } from './utils.js';
import regUrl from './fonts/Roboto_400Regular.ttf?url';
import boldUrl from './fonts/Roboto_700Bold.ttf?url';

const TYPE = { chi: 'Chi', thu: 'Thu', chuyen: 'Chuyển' };

/** Gom dữ liệu báo cáo cho khoảng [from,to]. */
export function buildReport(from, to, walletId) {
  const txs = S.transactions({ from, to, walletId }).slice().reverse(); // cũ → mới
  const t = S.totals(txs);
  const row = (x) => {
    const c = S.catById(x.categoryId);
    const root = S.rootOf(c);
    const w = S.walletById(x.walletId);
    const w2 = x.toWalletId ? S.walletById(x.toWalletId) : null;
    return {
      date: x.date,
      type: x.type,
      typeLabel: TYPE[x.type],
      category: x.type === 'chuyen' ? 'Chuyển khoản' : root ? root.name : 'Chưa phân loại',
      sub: x.type === 'chuyen' ? '' : c && c.parentId ? c.name : '',
      wallet: x.type === 'chuyen' ? `${w ? w.name : '?'} → ${w2 ? w2.name : '?'}` : w ? w.name : '',
      note: [x.merchantId && S.merchantById(x.merchantId) ? '[' + S.merchantById(x.merchantId).name + ']' : '', x.note].filter(Boolean).join(' '),
      amount: x.amount,
    };
  };
  return {
    from,
    to,
    rows: txs.map(row),
    thu: t.thu,
    chi: t.chi,
    net: t.net,
    catChi: S.byCategory(txs, 'chi'),
    catThu: S.byCategory(txs, 'thu'),
    walletName: walletId ? S.walletById(walletId)?.name || '' : '',
    wallets: S.wallets().filter((w) => !walletId || w.id === walletId).map((w) => ({ name: w.name, balance: S.walletBalance(w.id) })),
    balance: walletId ? S.walletBalance(walletId) : S.totalBalance(),
    count: txs.length,
  };
}

export const baseName = (r) => `SoThuChi_${r.from}_${r.to}${r.walletName ? '_' + r.walletName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').replace(/[^A-Za-z0-9]+/g, '') : ''}`;

const nowStr = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

function toB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
async function fontB64(url) {
  const r = await fetch(url);
  return toB64(await r.arrayBuffer());
}

// ------------------------------------------------------------------ PDF
export async function makePdf(r, who = '') {
  const [{ jsPDF }, { autoTable }, reg, bold] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    fontB64(regUrl),
    fontB64(boldUrl),
  ]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.addFileToVFS('Roboto-Regular.ttf', reg);
  doc.addFileToVFS('Roboto-Bold.ttf', bold);
  doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
  doc.addFont('Roboto-Bold.ttf', 'Roboto', 'bold');
  doc.setFont('Roboto', 'normal');

  const W = doc.internal.pageSize.getWidth();
  const M = 14;
  const GREEN = [14, 159, 110];
  const RED = [220, 60, 60];
  let y = 18;

  doc.setFont('Roboto', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(...GREEN);
  doc.text('SỔ THU CHI', M, y);
  doc.setFontSize(11);
  doc.setTextColor(60);
  y += 7;
  doc.setFont('Roboto', 'normal');
  doc.text(`Từ ngày ${dmy(r.from)} đến ngày ${dmy(r.to)}${r.walletName ? ' · Nguồn tiền: ' + r.walletName : ''}`, M, y);
  y += 5.5;
  doc.setFontSize(9);
  doc.setTextColor(120);
  doc.text(`Xuất lúc ${nowStr()}${who ? ' · ' + who : ''}`, M, y);
  y += 7;

  // 3 ô tổng hợp
  const boxW = (W - M * 2 - 8) / 3;
  const boxes = [
    ['Tổng thu', r.thu, GREEN],
    ['Tổng chi', r.chi, RED],
    ['Chênh lệch', r.net, r.net >= 0 ? GREEN : RED],
  ];
  boxes.forEach(([label, val, col], i) => {
    const x = M + i * (boxW + 4);
    doc.setDrawColor(220);
    doc.setFillColor(248, 250, 249);
    doc.roundedRect(x, y, boxW, 17, 2, 2, 'FD');
    doc.setFontSize(9);
    doc.setTextColor(110);
    doc.text(label, x + 4, y + 6);
    doc.setFont('Roboto', 'bold');
    doc.setFontSize(12.5);
    doc.setTextColor(...col);
    doc.text(money(val), x + 4, y + 13);
    doc.setFont('Roboto', 'normal');
  });
  y += 23;

  const common = {
    styles: { font: 'Roboto', fontSize: 9, cellPadding: 1.8, textColor: 40, lineColor: [225, 230, 228], lineWidth: 0.1 },
    headStyles: { font: 'Roboto', fontStyle: 'bold', fillColor: GREEN, textColor: 255 },
    alternateRowStyles: { fillColor: [247, 250, 249] },
    margin: { left: M, right: M },
  };
  const right = (cols, extra) => (d) => {
    if (cols.includes(d.column.index)) d.cell.styles.halign = 'right';
    if (extra) extra(d);
  };
  const section = (title) => {
    doc.setFont('Roboto', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(30);
    doc.text(title, M, y);
    y += 2.5;
  };
  const catTable = (title, list, total, color) => {
    if (!list.length) return;
    if (y > 250) { doc.addPage(); y = 18; }
    section(title);
    autoTable(doc, {
      ...common,
      startY: y,
      head: [['Danh mục', 'Số giao dịch', 'Số tiền', 'Tỷ lệ']],
      body: list.map((c) => [c.name, String(c.count), fmt(c.amount), c.pct.toFixed(1).replace('.', ',') + '%']),
      foot: [['Tổng cộng', '', fmt(total), '100%']],
      footStyles: { font: 'Roboto', fontStyle: 'bold', fillColor: [235, 245, 241], textColor: color },
      didParseCell: right([1, 2, 3]),
    });
    y = doc.lastAutoTable.finalY + 8;
  };
  catTable('Chi tiêu theo danh mục', r.catChi, r.chi, RED);
  catTable('Thu nhập theo danh mục', r.catThu, r.thu, GREEN);

  if (y > 235) { doc.addPage(); y = 18; }
  section('Số dư các nguồn tiền hiện tại');
  autoTable(doc, {
    ...common,
    startY: y,
    head: [['Nguồn tiền', 'Số dư']],
    body: r.wallets.map((w) => [w.name, fmt(w.balance)]),
    foot: [['Tổng', fmt(r.balance)]],
    footStyles: { font: 'Roboto', fontStyle: 'bold', fillColor: [235, 245, 241], textColor: 40 },
    didParseCell: right([1]),
  });
  y = doc.lastAutoTable.finalY + 8;

  if (y > 240) { doc.addPage(); y = 18; }
  section(`Chi tiết giao dịch (${r.count})`);
  autoTable(doc, {
    ...common,
    startY: y,
    head: [['Ngày', 'Loại', 'Danh mục', 'Nguồn tiền', 'Ghi chú', 'Số tiền']],
    body: r.rows.map((x) => [
      dmy(x.date).slice(0, 5) + '/' + x.date.slice(2, 4),
      x.typeLabel,
      x.sub ? `${x.category} › ${x.sub}` : x.category,
      x.wallet,
      x.note,
      (x.type === 'chi' ? '-' : x.type === 'thu' ? '+' : '') + fmt(x.amount),
    ]),
    columnStyles: { 0: { cellWidth: 19 }, 1: { cellWidth: 15 }, 2: { cellWidth: 44 }, 3: { cellWidth: 26 }, 5: { cellWidth: 27 } },
    didParseCell: right([5], (d) => {
      if (d.section === 'body' && d.column.index === 5) {
        const t = r.rows[d.row.index].type;
        d.cell.styles.textColor = t === 'chi' ? RED : t === 'thu' ? GREEN : 90;
        d.cell.styles.fontStyle = 'bold';
      }
    }),
  });

  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFont('Roboto', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(140);
    doc.text(`Trang ${i}/${n}`, W - M, 290, { align: 'right' });
    doc.text('Sổ Thu Chi', M, 290);
  }
  return doc.output('arraybuffer');
}

// ---------------------------------------------------------------- Excel
export async function makeXlsx(r, who = '') {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sổ Thu Chi';
  wb.created = new Date();
  const GREEN = 'FF0E9F6E';
  const head = (row) => {
    row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    row.alignment = { vertical: 'middle', horizontal: 'center' };
    row.eachCell((c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
      c.border = { bottom: { style: 'thin', color: { argb: 'FFB7D9CB' } } };
    });
    row.height = 22;
  };
  const NUM = '#,##0';

  // --- Sheet 1: giao dịch
  const ws = wb.addWorksheet('Giao dịch', { views: [{ state: 'frozen', ySplit: 4 }] });
  ws.mergeCells('A1:I1');
  ws.getCell('A1').value = 'SỔ THU CHI';
  ws.getCell('A1').font = { bold: true, size: 16, color: { argb: GREEN } };
  ws.mergeCells('A2:I2');
  ws.getCell('A2').value = `Từ ngày ${dmy(r.from)} đến ngày ${dmy(r.to)}${r.walletName ? ' · Nguồn tiền: ' + r.walletName : ''} · Xuất lúc ${nowStr()}${who ? ' · ' + who : ''}`;
  ws.getCell('A2').font = { color: { argb: 'FF666666' } };
  ws.addRow([]);
  ws.addRow(['Ngày', 'Loại', 'Danh mục', 'Danh mục con', 'Nguồn tiền', 'Ghi chú', 'Thu', 'Chi', 'Chuyển khoản']);
  head(ws.getRow(4));
  ws.columns = [
    { width: 12 }, { width: 10 }, { width: 22 }, { width: 24 }, { width: 22 }, { width: 36 }, { width: 16 }, { width: 16 }, { width: 16 },
  ];
  for (const x of r.rows) {
    const [yy, mm, dd] = x.date.split('-').map(Number);
    const row = ws.addRow([
      new Date(Date.UTC(yy, mm - 1, dd)),
      x.typeLabel,
      x.category,
      x.sub,
      x.wallet,
      x.note,
      x.type === 'thu' ? x.amount : null,
      x.type === 'chi' ? x.amount : null,
      x.type === 'chuyen' ? x.amount : null,
    ]);
    row.getCell(1).numFmt = 'dd/mm/yyyy';
    row.getCell(1).alignment = { horizontal: 'center' };
    row.getCell(7).numFmt = NUM;
    row.getCell(8).numFmt = NUM;
    row.getCell(9).numFmt = NUM;
    row.getCell(7).font = { color: { argb: 'FF0E9F6E' } };
    row.getCell(8).font = { color: { argb: 'FFDC3C3C' } };
  }
  const last = ws.rowCount;
  const tot = ws.addRow(['', '', '', '', '', 'Tổng cộng', { formula: `SUM(G5:G${Math.max(last, 5)})`, result: r.thu }, { formula: `SUM(H5:H${Math.max(last, 5)})`, result: r.chi }]);
  tot.font = { bold: true };
  tot.getCell(7).numFmt = NUM;
  tot.getCell(8).numFmt = NUM;
  tot.eachCell((c) => (c.border = { top: { style: 'thin' } }));
  ws.addRow(['', '', '', '', '', 'Chênh lệch (Thu - Chi)', { formula: `G${tot.number}-H${tot.number}`, result: r.net }]).font = { bold: true };
  ws.getRow(tot.number + 1).getCell(7).numFmt = NUM;
  ws.autoFilter = { from: 'A4', to: `I${Math.max(last, 4)}` };

  // --- Sheet 2: theo danh mục
  const wc = wb.addWorksheet('Theo danh mục');
  wc.columns = [{ width: 12 }, { width: 28 }, { width: 14 }, { width: 18 }, { width: 10 }];
  wc.addRow(['Loại', 'Danh mục', 'Số giao dịch', 'Số tiền', 'Tỷ lệ']);
  head(wc.getRow(1));
  const addCats = (label, list) => {
    for (const c of list) {
      const row = wc.addRow([label, c.name, c.count, c.amount, c.pct / 100]);
      row.getCell(4).numFmt = NUM;
      row.getCell(5).numFmt = '0.0%';
      for (const k of c.kids) {
        const kr = wc.addRow(['', '   ' + k.name, null, k.amount, null]);
        kr.getCell(4).numFmt = NUM;
        kr.font = { color: { argb: 'FF777777' }, size: 10 };
      }
    }
  };
  addCats('Chi', r.catChi);
  addCats('Thu', r.catThu);

  // --- Sheet 3: tổng quan
  const wo = wb.addWorksheet('Tổng quan');
  wo.columns = [{ width: 28 }, { width: 20 }];
  const put = (a, b, bold) => {
    const row = wo.addRow([a, b]);
    row.getCell(2).numFmt = NUM;
    if (bold) row.font = { bold: true };
    return row;
  };
  put('Từ ngày', dmy(r.from));
  put('Đến ngày', dmy(r.to));
  put('Số giao dịch', r.count);
  put('Tổng thu', r.thu, true).getCell(2).font = { bold: true, color: { argb: 'FF0E9F6E' } };
  put('Tổng chi', r.chi, true).getCell(2).font = { bold: true, color: { argb: 'FFDC3C3C' } };
  put('Chênh lệch', r.net, true);
  wo.addRow([]);
  const h = wo.addRow(['Ví / Tài khoản', 'Số dư hiện tại']);
  head(h);
  for (const w of r.wallets) put(w.name, w.balance);
  put('Tổng số dư', r.balance, true);

  return wb.xlsx.writeBuffer();
}

// ------------------------------------------------------ Lưu / chia sẻ / gửi
export async function buildFiles(r, kinds, who) {
  const files = [];
  if (kinds.includes('pdf'))
    files.push({ filename: baseName(r) + '.pdf', mime: 'application/pdf', base64: toB64(await makePdf(r, who)) });
  if (kinds.includes('xlsx'))
    files.push({
      filename: baseName(r) + '.xlsx',
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      base64: toB64(await makeXlsx(r, who)),
    });
  return files;
}

export async function saveFiles(files) {
  if (Capacitor.isNativePlatform()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
    const uris = [];
    for (const f of files) {
      const res = await Filesystem.writeFile({ path: f.filename, data: f.base64, directory: Directory.Cache });
      uris.push(res.uri);
    }
    await Share.share({ title: 'Sổ Thu Chi', text: 'Dữ liệu thu chi', files: uris, dialogTitle: 'Lưu hoặc gửi file' });
    return;
  }
  for (const f of files) {
    const bin = atob(f.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: f.mime }));
    a.download = f.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}
