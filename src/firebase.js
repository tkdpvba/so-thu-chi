import { firebaseConfig } from './firebase-config.js';

export const isConfigured = () => !!(firebaseConfig.apiKey && firebaseConfig.projectId);

let cache = null;
/** Khởi tạo Firebase khi cần (tải muộn để app mở nhanh). */
export async function fb() {
  if (!isConfigured()) throw new Error('Chưa cấu hình Firebase (xem SETUP.md).');
  if (cache) return cache;
  const [{ initializeApp }, authMod, fsMod] = await Promise.all([
    import('firebase/app'),
    import('firebase/auth'),
    import('firebase/firestore'),
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = authMod.initializeAuth(app, {
    persistence: [authMod.indexedDBLocalPersistence, authMod.browserLocalPersistence],
  });
  auth.languageCode = 'vi';
  const db = fsMod.getFirestore(app);
  cache = { app, auth, db, authMod, fsMod };
  return cache;
}
