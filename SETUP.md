# Sổ Thu Chi – hướng dẫn cài đặt

App Android ghi thu chi, có đăng nhập bằng **số điện thoại / Google (Gmail) / email**, **sao lưu & đồng bộ** bằng tài khoản, **xuất PDF và Excel lưu về điện thoại**.

Gồm app (thư mục `src`, `android`) và Firebase (đăng nhập + lưu dữ liệu).

> Chưa làm bước Firebase thì app vẫn dùng được ở chế độ lưu trên máy (chưa đăng nhập/sao lưu).

## Thông tin cố định của app

| Mục | Giá trị |
|---|---|
| Package name | `com.sothuchi.app` |
| SHA-1 | `01:0B:63:A4:A1:5D:94:38:06:E9:6E:AE:F5:43:31:07:00:1E:5B:8B` |
| SHA-256 | `AA:F3:BD:C6:71:7D:63:35:0F:ED:B4:25:D5:7C:B3:3F:DB:43:04:36:83:D4:70:D3:D1:87:E9:C2:67:B9:FC:BE` |

APK luôn được ký bằng `android/app/sothuchi.keystore` (đã có sẵn trong repo, mật khẩu `sothuchi123`), nên SHA ở trên không đổi giữa các lần build. Nếu muốn dùng keystore riêng, hãy tạo mới, sửa `android/app/build.gradle` và đăng ký lại SHA trong Firebase.

## Bước 1 – Tạo project Firebase

1. Vào https://console.firebase.google.com → **Add project**.
2. **Build → Authentication → Sign-in method**, bật 3 mục: **Google**, **Phone**, **Email/Password**.
3. **Build → Firestore Database → Create database** (chọn vùng `asia-southeast1` hoặc gần Việt Nam).
4. **Project settings → Your apps → Add app → Android**:
   - Package name: `com.sothuchi.app`
   - Thêm **SHA-1** và **SHA-256** ở bảng trên (nút *Add fingerprint*).
   - Tải **google-services.json** và đặt vào `android/app/google-services.json`.
   - Làm bước này **sau khi** đã bật Google sign-in và thêm SHA, rồi mới tải file (để file có đủ OAuth client).
5. Cũng ở *Your apps* bấm **Add app → Web (</>)**, đăng ký, copy khối `firebaseConfig` và dán vào `src/firebase-config.js`.
6. Muốn thử đăng nhập SĐT mà không tốn SMS: Authentication → Sign-in method → Phone → *Phone numbers for testing*.

## Bước 2 – Quy tắc bảo mật Firestore

Cài Firebase CLI (`npm i -g firebase-tools`), rồi:

```bash
firebase login
firebase use --add            # chọn project vừa tạo
firebase deploy --only firestore:rules
```

Không cần gói Blaze nếu chỉ dùng Firestore và đăng nhập (SMS có thể có hạn mức riêng của Firebase).

## Bước 3 – Build APK

**Cách A – GitHub Actions (khuyên dùng):**
1. Tạo repo **private** trên GitHub, đẩy toàn bộ thư mục này lên nhánh `main`.
2. Vào tab **Actions → Build APK**, đợi chạy xong, tải artifact **SoThuChi-apk** (file `app-release.apk`), cài lên điện thoại.

**Cách B – Trên máy có Android Studio / JDK 21 + Android SDK:**
```bash
npm ci
npm run build
npx cap sync android
cd android && ./gradlew assembleRelease
# file: android/app/build/outputs/apk/release/app-release.apk
```

Mỗi lần sửa `src/` hoặc `src/firebase-config.js`, chạy lại `npm run build && npx cap sync android` (Actions tự làm).

## Cách dùng

- **Thêm giao dịch**: nút `+` giữa thanh dưới (Chi tiêu / Thu nhập / Chuyển khoản giữa các ví).
- **Sổ giao dịch**: xem theo tháng, tìm kiếm, lọc theo loại và ví; chạm vào giao dịch để sửa/xóa.
- **Báo cáo**: tuần / tháng / quý / năm, biểu đồ theo danh mục và theo thời gian.
- **Quét QR**: nút 📷 ở Tổng quan hoặc trong form thêm giao dịch. Quét mã VietQR của quán (hoặc chọn ảnh QR trong máy) là tự điền số tiền, ghi chú; đặt tên quán một lần, lần sau quét cùng mã sẽ tự điền quán, danh mục và ví. Lần đầu app sẽ xin quyền camera.
- **Quán quen**: Thêm → Quán quen (xem số lần ghé, tổng chi, sửa danh mục mặc định).
- **Lịch chi tiêu**: ở Tổng quan và Báo cáo (tháng), ô càng đậm là ngày chi càng nhiều; chạm vào ngày để xem/thêm giao dịch.
- **Thêm → Nguồn tiền, Danh mục, Ngân sách**.
- **Thêm → Đăng nhập**: dữ liệu tự đồng bộ lên tài khoản; đăng nhập trên máy khác sẽ tải lại toàn bộ. Dữ liệu vẫn ghi được khi mất mạng và tự đồng bộ khi có mạng.
- **Xuất dữ liệu**: chọn khoảng thời gian, PDF/Excel, rồi **Lưu file về điện thoại** (hộp thoại chia sẻ của Android: chọn Lưu vào Tệp/Drive hoặc gửi qua app khác).

## Lỗi thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| Đăng nhập Google báo lỗi cấu hình (mã 10 / 12500) | Chưa thêm SHA-1/SHA-256 vào Firebase, hoặc `google-services.json` tải trước khi thêm SHA. Thêm SHA rồi tải lại file, build lại. |
| Gửi mã SMS bị từ chối | Kiểm tra đã bật Phone sign-in và thêm SHA-256; bật **Play Integrity API** trong Google Cloud của project. Có thể hiện cửa sổ xác minh reCAPTCHA, đó là bình thường. |
| "Máy chủ từ chối" khi sao lưu | Chưa deploy `firestore.rules`. |

## Lưu ý

- Giữ repo ở chế độ **private** vì có chứa keystore và cấu hình Firebase.
- Đăng xuất sẽ xóa dữ liệu trên máy sau khi đã sao lưu lên đám mây; app có hỏi xác nhận.
- Dữ liệu trên máy chỉ nằm trong bộ nhớ của app: nếu chưa đăng nhập mà gỡ app hoặc xóa dữ liệu app thì mất, nên hãy đăng nhập để sao lưu.
