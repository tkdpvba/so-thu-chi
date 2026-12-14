import { Capacitor } from '@capacitor/core';
import { fb, isConfigured } from './firebase.js';

const native = Capacitor.isNativePlatform();
let plugin = null;
async function np() {
  if (!plugin) plugin = (await import('@capacitor-firebase/authentication')).FirebaseAuthentication;
  return plugin;
}

const ERR = {
  'auth/invalid-phone-number': 'Số điện thoại không hợp lệ.',
  'auth/missing-phone-number': 'Hãy nhập số điện thoại.',
  'auth/too-many-requests': 'Bạn thử quá nhiều lần, vui lòng đợi một lúc rồi thử lại.',
  'auth/quota-exceeded': 'Đã hết hạn mức gửi SMS của dự án Firebase.',
  'auth/invalid-verification-code': 'Mã xác minh không đúng.',
  'auth/code-expired': 'Mã đã hết hạn, hãy gửi lại mã mới.',
  'auth/invalid-credential': 'Email hoặc mật khẩu không đúng.',
  'auth/wrong-password': 'Mật khẩu không đúng.',
  'auth/user-not-found': 'Tài khoản không tồn tại.',
  'auth/email-already-in-use': 'Email này đã được đăng ký, hãy đăng nhập.',
  'auth/weak-password': 'Mật khẩu cần ít nhất 6 ký tự.',
  'auth/invalid-email': 'Email không hợp lệ.',
  'auth/network-request-failed': 'Không có kết nối mạng.',
  'auth/popup-closed-by-user': 'Bạn đã đóng cửa sổ đăng nhập.',
  'auth/operation-not-allowed': 'Phương thức đăng nhập này chưa được bật trong Firebase Console.',
  'auth/app-not-authorized': 'Ứng dụng chưa được cấp quyền (kiểm tra SHA-1/SHA-256 trong Firebase).',
};
export function authError(e) {
  const code = e?.code || '';
  if (ERR[code]) return ERR[code];
  const msg = String(e?.message || e || '');
  if (/cancel/i.test(msg)) return 'Đã hủy đăng nhập.';
  if (/12500|10:|developer_error/i.test(msg)) return 'Đăng nhập Google lỗi cấu hình: kiểm tra SHA-1/SHA-256 và google-services.json (xem SETUP.md).';
  if (/17499|invalid-app-credential|app_not_authorized/i.test(msg)) return 'Xác minh SĐT bị từ chối: kiểm tra SHA-1/SHA-256 và bật Play Integrity (xem SETUP.md).';
  return msg || 'Có lỗi xảy ra, vui lòng thử lại.';
}

export async function watchUser(cb) {
  if (!isConfigured()) return cb(null);
  const { auth, authMod } = await fb();
  authMod.onAuthStateChanged(auth, (u) => cb(u));
}

export async function currentUser() {
  if (!isConfigured()) return null;
  const { auth } = await fb();
  return auth.currentUser;
}

export async function loginGoogle() {
  const { auth, authMod } = await fb();
  if (native) {
    const r = await (await np()).signInWithGoogle();
    const cred = authMod.GoogleAuthProvider.credential(r.credential?.idToken || null, r.credential?.accessToken || null);
    return authMod.signInWithCredential(auth, cred);
  }
  return authMod.signInWithPopup(auth, new authMod.GoogleAuthProvider());
}

/** Gửi mã SMS. Trả về { confirm(code) }. */
export async function startPhone(phoneE164) {
  const { auth, authMod } = await fb();
  if (!native) {
    const holder = document.getElementById('recaptcha');
    if (window.__rc) try { window.__rc.clear(); } catch (e) { /* ignore */ }
    holder.innerHTML = '';
    window.__rc = new authMod.RecaptchaVerifier(auth, holder, { size: 'invisible' });
    const conf = await authMod.signInWithPhoneNumber(auth, phoneE164, window.__rc);
    return { confirm: (code) => conf.confirm(code) };
  }
  const P = await np();
  return new Promise(async (resolve, reject) => {
    const hs = [];
    const done = () => hs.forEach((h) => h.remove());
    hs.push(
      await P.addListener('phoneCodeSent', (ev) => {
        done();
        resolve({
          confirm: (code) =>
            authMod.signInWithCredential(auth, authMod.PhoneAuthProvider.credential(ev.verificationId, code)),
        });
      })
    );
    hs.push(
      await P.addListener('phoneVerificationFailed', (ev) => {
        done();
        reject(new Error(ev.message || 'Gửi mã thất bại'));
      })
    );
    try {
      await P.signInWithPhoneNumber({ phoneNumber: phoneE164 });
    } catch (e) {
      done();
      reject(e);
    }
  });
}

export async function loginEmail(email, pass) {
  const { auth, authMod } = await fb();
  return authMod.signInWithEmailAndPassword(auth, email.trim(), pass);
}
export async function registerEmail(email, pass) {
  const { auth, authMod } = await fb();
  return authMod.createUserWithEmailAndPassword(auth, email.trim(), pass);
}
export async function resetPassword(email) {
  const { auth, authMod } = await fb();
  return authMod.sendPasswordResetEmail(auth, email.trim());
}
export async function logout() {
  const { auth, authMod } = await fb();
  if (native) try { await (await np()).signOut(); } catch (e) { /* ignore */ }
  await authMod.signOut(auth);
}
export function userLabel(u) {
  if (!u) return '';
  return u.email || u.phoneNumber || u.displayName || 'Tài khoản';
}
