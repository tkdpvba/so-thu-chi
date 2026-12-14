import { short, esc } from './utils.js';

/** Biểu đồ tròn rỗng. items: [{amount,color}] */
export function donut(items, { size = 150, thick = 22, top = '', bottom = '' } = {}) {
  const total = items.reduce((s, i) => s + i.amount, 0);
  const r = (size - thick) / 2;
  const c = 2 * Math.PI * r;
  let off = 0;
  let arcs = '';
  if (total > 0) {
    for (const it of items) {
      const len = (it.amount / total) * c;
      const gap = items.length > 1 && len > 2 ? 1.5 : 0;
      arcs += `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${it.color}" stroke-width="${thick}" stroke-dasharray="${Math.max(len - gap, 0.1)} ${c}" stroke-dashoffset="${-off}" transform="rotate(-90 ${size / 2} ${size / 2})"/>`;
      off += len;
    }
  } else {
    arcs = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="#e5ebe8" stroke-width="${thick}"/>`;
  }
  return `<svg class="donut" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">${arcs}
    <text x="50%" y="${bottom ? '46%' : '52%'}" text-anchor="middle" class="d-top">${esc(top)}</text>
    ${bottom ? `<text x="50%" y="60%" text-anchor="middle" class="d-bot">${esc(bottom)}</text>` : ''}</svg>`;
}

/** Biểu đồ cột. data: [{label,value}] */
export function bars(data, { color = '#0e9f6e', height = 130 } = {}) {
  const W = 320, padL = 6, padB = 18, padT = 14;
  const max = Math.max(1, ...data.map((d) => d.value));
  const n = data.length || 1;
  const bw = (W - padL * 2) / n;
  const bwid = Math.max(2, Math.min(22, bw * 0.66));
  const H = height;
  let g = '';
  const every = n > 16 ? Math.ceil(n / 8) : 1;
  data.forEach((d, i) => {
    const h = ((H - padB - padT) * d.value) / max;
    const x = padL + i * bw + (bw - bwid) / 2;
    const y = H - padB - h;
    g += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bwid.toFixed(1)}" height="${Math.max(h, d.value ? 1.5 : 0).toFixed(1)}" rx="2" fill="${color}" opacity="${d.value ? 1 : 0.15}"/>`;
    if (i % every === 0) g += `<text x="${(x + bwid / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle" class="ax">${esc(d.label)}</text>`;
  });
  const mi = data.findIndex((d) => d.value === max && max > 1);
  if (mi >= 0) {
    const x = padL + mi * bw + bw / 2;
    g += `<text x="${Math.min(Math.max(x, 22), W - 22).toFixed(1)}" y="${padT - 3}" text-anchor="middle" class="ax mx">${short(max)}</text>`;
  }
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" class="bars">${g}</svg>`;
}
