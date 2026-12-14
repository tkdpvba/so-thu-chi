import jsQR from 'jsqr';

// Mã BIN ngân hàng (VietQR/NAPAS) → tên
const BANKS = {
  970436: 'Vietcombank', 970415: 'VietinBank', 970418: 'BIDV', 970405: 'Agribank', 970407: 'Techcombank',
  970422: 'MB Bank', 970423: 'TPBank', 970432: 'VPBank', 970416: 'ACB', 970403: 'Sacombank',
  970441: 'VIB', 970443: 'SHB', 970437: 'HDBank', 970448: 'OCB', 970431: 'Eximbank', 970426: 'MSB',
  970429: 'SCB', 970406: 'DongA Bank', 970440: 'SeABank', 970449: 'LPBank', 970425: 'ABBank',
  970438: 'BaoViet Bank', 970428: 'Nam A Bank', 970419: 'NCB', 970409: 'BacA Bank', 970412: 'PVcomBank',
  970424: 'Shinhan', 970457: 'Woori', 970430: 'PG Bank', 970433: 'VietBank', 970452: 'KienlongBank',
  970444: 'CB Bank', 970446: 'Co-opBank', 970454: 'VietCapital Bank', 970414: 'Oceanbank', 970427: 'VietABank',
};

/** Tách chuỗi TLV theo chuẩn EMVCo (tag 2 ký tự, độ dài 2 ký tự). */
function tlv(str) {
  const out = {};
  let i = 0;
  while (i < str.length) {
    if (i + 4 > str.length) return null;
    const tag = str.substr(i, 2);
    const len = parseInt(str.substr(i + 2, 2), 10);
    if (!/^\d{2}$/.test(tag) || Number.isNaN(len) || i + 4 + len > str.length) return null;
    out[tag] = str.substr(i + 4, len);
    i += 4 + len;
  }
  return out;
}

/** Đọc mã QR thanh toán EMVCo / VietQR. Trả về null nếu không phải. */
export function parseEmv(text) {
  const s = String(text || '').trim();
  if (!s.startsWith('000201')) return null;
  const top = tlv(s);
  if (!top || !top['58'] && !top['53'] && !top['38']) return null;

  let amount = 0;
  if (top['54']) {
    const a = parseFloat(top['54']);
    if (a > 0) amount = Math.round(a);
  }
  const add = top['62'] ? tlv(top['62']) || {} : {};
  const note = (add['08'] || add['05'] || '').trim();
  let bin = '', account = '', provider = '', guid = '', extra = '';

  for (let t = 26; t <= 51; t++) {
    const raw = top[String(t)];
    if (!raw) continue;
    const sub = tlv(raw);
    if (!sub) continue;
    const g = sub['00'] || '';
    if (/A000000727/i.test(g) || t === 38) {
      // VietQR: 01 = {00: BIN, 01: số tài khoản/thẻ}
      const ben = sub['01'] ? tlv(sub['01']) : null;
      if (ben) {
        bin = ben['00'] || '';
        account = ben['01'] || '';
      }
      guid = g;
      break;
    }
    if (!guid) {
      guid = g;
      extra = sub['01'] || sub['02'] || '';
      provider = /momo/i.test(g) ? 'MoMo' : /zalo/i.test(g) ? 'ZaloPay' : /vnpay/i.test(g) ? 'VNPay' : /viettel/i.test(g) ? 'Viettel Money' : g;
    }
  }
  const bank = BANKS[bin] || (bin ? 'NH ' + bin : '');
  const name = (top['59'] || '').trim();
  let key;
  if (bin && account) key = `vq:${bin}:${account}`;
  else if (guid && extra) key = `${guid}:${extra}`;
  else if (name) key = 'n:' + name.toLowerCase();
  else key = 'q:' + s.slice(0, 40);
  const info = [bank || provider, account || extra].filter(Boolean).join(' · ');
  return { amount, note, name, city: (top['60'] || '').trim(), bank, account, key, info, raw: s };
}

// ------------------------------------------------------------- Giải mã ảnh
function decodeCanvas(ctx, w, h, both) {
  const img = ctx.getImageData(0, 0, w, h);
  const r = jsQR(img.data, w, h, { inversionAttempts: both ? 'attemptBoth' : 'dontInvert' });
  return r ? r.data : null;
}

export async function decodeFile(file) {
  const bmp = await createImageBitmap(file);
  // thử vài kích thước vì mã nhỏ/lớn đọc được ở cỡ khác nhau
  for (const max of [1400, 900, 600]) {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0, w, h);
    const t = decodeCanvas(ctx, w, h, true);
    if (t) return t;
  }
  return null;
}

// -------------------------------------------------------------- Camera
export const scanner = { stream: null, timer: null, busy: false };

export async function startScan(video, onText) {
  stopScan();
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Thiết bị không hỗ trợ camera trong ứng dụng.');
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  scanner.stream = stream;
  video.srcObject = stream;
  video.setAttribute('playsinline', 'true');
  await video.play().catch(() => {});
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d', { willReadFrequently: true });
  scanner.timer = setInterval(() => {
    if (scanner.busy || !scanner.stream) return;
    const v = document.getElementById('scanv') || video;
    if (!v.videoWidth) return;
    scanner.busy = true;
    try {
      const k = Math.min(1, 720 / v.videoWidth);
      c.width = Math.round(v.videoWidth * k);
      c.height = Math.round(v.videoHeight * k);
      ctx.drawImage(v, 0, 0, c.width, c.height);
      const t = decodeCanvas(ctx, c.width, c.height, false);
      if (t) onText(t);
    } finally {
      scanner.busy = false;
    }
  }, 180);
}

export function reattach(video) {
  if (scanner.stream && video && video.srcObject !== scanner.stream) {
    video.srcObject = scanner.stream;
    video.play().catch(() => {});
  }
}

export function stopScan() {
  clearInterval(scanner.timer);
  scanner.timer = null;
  if (scanner.stream) scanner.stream.getTracks().forEach((t) => t.stop());
  scanner.stream = null;
}
