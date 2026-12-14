import { fb, isConfigured } from './firebase.js';
import * as S from './store.js';
import { debounce } from './utils.js';

export const sync = { status: 'off', error: '', user: null };
const subs = new Set();
export const onSync = (fn) => (subs.add(fn), () => subs.delete(fn));
const setSt = (patch) => {
  Object.assign(sync, patch);
  subs.forEach((f) => f());
};

let running = false;
let again = false;
const OVERLAP = 5 * 60 * 1000; // lệch đồng hồ giữa các máy

export async function syncNow() {
  if (!isConfigured() || !sync.user) return false;
  if (running) {
    again = true;
    return false;
  }
  running = true;
  setSt({ status: 'syncing', error: '' });
  try {
    const { db, fsMod } = await fb();
    const { collection, query, where, getDocs, writeBatch, doc } = fsMod;
    const col = collection(db, 'users', sync.user.uid, 'data');
    const st = S.get();

    // 1) KÉO: lấy bản ghi mới hơn từ máy chủ
    const since = Math.max(0, (st.meta.lastPull || 0) - OVERLAP);
    const snap = await getDocs(query(col, where('updatedAt', '>', since)));
    let maxSeen = st.meta.lastPull || 0;
    let changed = false;
    snap.forEach((d) => {
      const { kind, ...rec } = d.data();
      if (!S.KINDS[kind]) return;
      if (S.applyRemote(kind, rec)) changed = true;
      maxSeen = Math.max(maxSeen, rec.updatedAt || 0);
    });
    st.meta.lastPull = maxSeen;

    // 2) ĐẨY: gửi các bản ghi đã sửa trên máy
    const keys = Object.keys(st.dirty);
    const sent = [];
    for (let i = 0; i < keys.length; i += 400) {
      const batch = writeBatch(db);
      const part = [];
      for (const key of keys.slice(i, i + 400)) {
        const [kind, ...rest] = key.split(':');
        const id = rest.join(':');
        const rec = S.find(kind, id);
        if (!rec) {
          delete st.dirty[key];
          continue;
        }
        batch.set(doc(col, kind + '_' + id), { kind, ...rec });
        part.push([key, rec.updatedAt]);
      }
      await batch.commit();
      sent.push(...part);
    }
    for (const [key, ts] of sent) {
      const [kind, ...rest] = key.split(':');
      const rec = S.find(kind, rest.join(':'));
      if (rec && rec.updatedAt === ts) delete st.dirty[key];
      st.meta.lastPull = Math.max(st.meta.lastPull, ts || 0);
    }
    st.meta.lastSync = Date.now();
    S.commit(!changed && !sent.length);
    setSt({ status: 'idle' });
    return true;
  } catch (e) {
    console.warn('sync error', e);
    setSt({ status: 'error', error: friendly(e) });
    return false;
  } finally {
    running = false;
    if (again) {
      again = false;
      setTimeout(syncNow, 500);
    }
  }
}

function friendly(e) {
  const c = e?.code || '';
  if (c.includes('permission-denied')) return 'Máy chủ từ chối: hãy triển khai firestore.rules (xem SETUP.md).';
  if (c.includes('unavailable') || c.includes('network')) return 'Không có kết nối mạng.';
  return e?.message || 'Đồng bộ thất bại';
}

/** Gọi khi trạng thái đăng nhập đổi. */
export async function attachUser(user) {
  sync.user = user;
  if (!user) return setSt({ status: 'off' });
  const st = S.get();
  if (st.meta.uid && st.meta.uid !== user.uid) {
    // máy này đang giữ dữ liệu của tài khoản khác → không trộn lẫn
    S.resetAll();
  }
  const first = !S.get().meta.uid;
  S.get().meta.uid = user.uid;
  if (first) {
    S.markAllDirty();
    S.get().meta.lastPull = 0;
  }
  await syncNow();
}

const autoSync = debounce(() => sync.user && Object.keys(S.get().dirty).length && syncNow(), 4000);
S.onChange(autoSync);
document.addEventListener('visibilitychange', () => !document.hidden && sync.user && syncNow());
