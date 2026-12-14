// Mock Firebase cho kiểm thử trong trình duyệt: "đám mây" lưu ở localStorage khóa 'mockcloud'.
const cloud = () => JSON.parse(localStorage.getItem('mockcloud') || '{}');
const saveCloud = (c) => localStorage.setItem('mockcloud', JSON.stringify(c));
let listeners = [];
const auth = { currentUser: JSON.parse(localStorage.getItem('mockuser') || 'null') };
const setUser = (u) => { auth.currentUser = u; localStorage.setItem('mockuser', JSON.stringify(u)); listeners.forEach((f) => f(u)); };
window.__mails = window.__mails || [];
const authMod = {
  onAuthStateChanged: (a, cb) => { listeners.push(cb); setTimeout(() => cb(auth.currentUser), 0); },
  signInWithEmailAndPassword: async (a, email) => { const u = { uid: 'u_' + email, email }; setUser(u); return { user: u }; },
  createUserWithEmailAndPassword: async (a, email) => { const u = { uid: 'u_' + email, email }; setUser(u); return { user: u }; },
  sendPasswordResetEmail: async () => {},
  signOut: async () => setUser(null),
  GoogleAuthProvider: class { static credential() { return {}; } },
  signInWithCredential: async () => { const u = { uid: 'u_google', email: 'g@gmail.com' }; setUser(u); return { user: u }; },
  signInWithPopup: async () => { const u = { uid: 'u_google', email: 'g@gmail.com' }; setUser(u); return { user: u }; },
};
const fsMod = {
  collection: (db, ...path) => ({ path: path.join('/') }),
  where: (f, op, v) => ({ f, op, v }),
  query: (col, w) => ({ col, w }),
  getDocs: async (q) => {
    const docs = Object.entries(cloud()[q.col.path] || {}).filter(([, d]) => d[q.w.f] > q.w.v);
    return { forEach: (fn) => docs.forEach(([id, d]) => fn({ id, data: () => d })) };
  },
  doc: (col, id) => ({ col, id }),
  writeBatch: () => {
    const ops = [];
    return { set: (ref, data) => ops.push([ref, data]), commit: async () => { const c = cloud(); for (const [r, d] of ops) { (c[r.col.path] ||= {})[r.id] = JSON.parse(JSON.stringify(d)); } saveCloud(c); } };
  },
};
const fnMod = {
  httpsCallable: (fns, name) => async (data) => { window.__mails.push({ name, ...data }); return { data: { ok: true } }; },
};
export const isConfigured = () => true;
export async function fb() { return { app: {}, auth, db: {}, functions: {}, authMod, fsMod, fnMod: {} }; }
