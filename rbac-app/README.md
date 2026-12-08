# IT4409 – Ex3 Fullstack RBAC

Ứng dụng quản lý người dùng và phân quyền theo vai trò (RBAC):

- **Backend:** Node.js, Express 5, MongoDB (Mongoose), JWT
- **Frontend:** React 18 (CDN), Axios, một file HTML duy nhất, không cần build
- **Kiểm thử:** Postman collection T01–T24 có test tự động

## Bản online

| Thành phần | Địa chỉ |
|---|---|
| Frontend | https://tranvietlinh.id.vn/rbac-app/ |
| Backend – Base URL | https://vietlinh.onrender.com/api/v1 |
| Health check | https://vietlinh.onrender.com/healthz |
| Mã nguồn | https://github.com/vietlinh610-jpg/vietlinh/tree/main/rbac-app |

> Backend chạy gói miễn phí của Render nên sẽ ngủ khi lâu không có truy cập. Lần đầu mở trang có thể báo *"Máy chủ phản hồi quá lâu"*. Đợi 30–60 giây rồi đăng nhập lại.

## Tài khoản dùng thử

Tạo bởi `backend/seed.js` từ dữ liệu trong `backend/seed-data.js`.

| Email | Vai trò |
|---|---|
| `gv.admin@rbac.local` | Super Admin – toàn quyền |
| `gv.manager@rbac.local` | User Manager – quản lý người dùng |
| `gv.auditor@rbac.local` | Auditor – chỉ xem |
| `gv.member@rbac.local` | Member – không có quyền quản trị |

Mật khẩu của 4 tài khoản này là giá trị biến `SEED_GV_PASSWORD` lúc chạy seed. Nếu không đặt biến này, mật khẩu là giá trị mặc định trong `seed-data.js`.

---

## Cách chạy dự án trên máy

### 1. Yêu cầu

| Công cụ | Ghi chú |
|---|---|
| [Node.js](https://nodejs.org) ≥ 20 | Kiểm tra bằng `node -v` |
| MongoDB | Một cluster [MongoDB Atlas](https://www.mongodb.com/atlas) M0 miễn phí, hoặc MongoDB cài trên máy (`mongodb://127.0.0.1:27017/it4409_rbac`) |
| VS Code + extension **Live Server** | Để mở Frontend. Có thể thay bằng Python, xem bước 5. |
| Postman (tùy chọn) | Để chạy bộ kiểm thử API |

### 2. Lấy mã nguồn

```bash
git clone https://github.com/vietlinh610-jpg/vietlinh.git
cd vietlinh/rbac-app
```

### 3. Cấu hình Backend

Tạo file `backend/.env` bằng cách sao chép file mẫu `backend/.env.example` (`cp .env.example .env`; Windows CMD: `copy .env.example .env`), hoặc tự tạo với nội dung như sau, rồi thay các giá trị `<...>`:

```env
PORT=3001
MONGODB_URI=<chuỗi kết nối MongoDB>
JWT_SECRET=<chuỗi ngẫu nhiên dài>
ACCESS_TOKEN_TTL=3600
CORS_ORIGINS=http://127.0.0.1:5500,http://localhost:5500
```

Ý nghĩa các biến:

| Biến | Bắt buộc | Ý nghĩa |
|---|---|---|
| `MONGODB_URI` | ✔ | Chuỗi kết nối MongoDB, có tên database, ví dụ `mongodb+srv://user:pass@cluster0.xxxx.mongodb.net/it4409_rbac` |
| `JWT_SECRET` | ✔ | Chuỗi ngẫu nhiên dài để ký token. Tạo bằng `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `PORT` | | Cổng Backend, mặc định `3001` |
| `ACCESS_TOKEN_TTL` | | Thời gian sống của token (giây), mặc định `3600` |
| `CORS_ORIGINS` | ✔ | Các địa chỉ Frontend được phép gọi API, cách nhau bởi dấu phẩy. Khi chạy trên máy: `http://127.0.0.1:5500,http://localhost:5500` |
| `LOGIN_MAX_FAILS`, `LOGIN_WINDOW_MS` | | Giới hạn số lần đăng nhập sai |
| `SEED_PASSWORD`, `SEED_GV_PASSWORD` | | Mật khẩu cho tài khoản mẫu khi chạy seed |

> Nếu dùng MongoDB Atlas: vào **Network Access** và thêm IP của máy bạn, hoặc `0.0.0.0/0`. Nếu không, Backend không kết nối được database.

### 4. Cài thư viện, tạo dữ liệu mẫu, chạy Backend

```bash
cd backend
npm install
npm run seed        # XÓA toàn bộ dữ liệu cũ của 3 collection rồi tạo lại dữ liệu mẫu
npm run dev         # chạy và tự khởi động lại khi sửa code (hoặc: npm start)
```

Khi thấy dòng `Server running on http://localhost:3001` là Backend đã chạy. Kiểm tra nhanh: mở http://localhost:3001/healthz, kết quả phải là `{"status":"ok"}`.

> Sửa `backend/seed-data.js` nếu muốn đổi danh sách người dùng hoặc vai trò mẫu, rồi chạy lại `npm run seed`.

### 5. Chạy Frontend

Giữ Backend đang chạy, rồi mở `frontend/index.html` qua một web server ở cổng **5500**:

- **Cách 1 – VS Code Live Server:** chuột phải vào `frontend/index.html` → **Open with Live Server**. Trang mở tại `http://127.0.0.1:5500/frontend/index.html`.
- **Cách 2 – Python:** chạy lệnh sau từ thư mục gốc `rbac-app`, rồi mở http://localhost:5500/frontend/
  ```bash
  python -m http.server 5500
  ```

Không mở file bằng cách nhấp đúp (`file://...`): trình duyệt sẽ chặn gọi API vì lỗi CORS.

Frontend tự chọn Backend theo nơi đang chạy (hằng `API_BASE` ở đầu file `frontend/app.js`):

| Trang mở tại | Frontend gọi tới |
|---|---|
| `localhost` / `127.0.0.1` | `http://localhost:3001/api/v1` |
| Tên miền khác (bản online) | `https://vietlinh.onrender.com/api/v1` |

### 6. Gặp lỗi thường gặp

| Hiện tượng | Nguyên nhân và cách xử lý |
|---|---|
| *Không kết nối được máy chủ (kiểm tra server, mạng hoặc CORS)* | Backend chưa chạy (làm lại bước 4), hoặc địa chỉ trang chưa có trong `CORS_ORIGINS`. Sửa `.env` xong phải khởi động lại Backend. |
| Backend báo lỗi kết nối MongoDB | Kiểm tra `MONGODB_URI`, mật khẩu, và Network Access trên Atlas. |
| *Máy chủ phản hồi quá lâu* (bản online) | Render đang khởi động lại sau khi ngủ. Đợi 30–60 giây rồi thử lại. |
| Đăng nhập báo 429 | Sai mật khẩu quá nhiều lần. Đợi hết thời gian `LOGIN_WINDOW_MS` (mặc định 15 phút) hoặc khởi động lại Backend. |
| Trang trắng hoặc giao diện cũ | Nhấn **Ctrl+F5** để tải lại không dùng bộ nhớ đệm. |

---

## Triển khai online

1. **MongoDB Atlas:** tạo cluster M0 và database user. Ở **Network Access**, thêm `0.0.0.0/0` (Render bản miễn phí không có IP cố định). Lấy chuỗi kết nối và thêm tên database `it4409_rbac`.
2. **Seed dữ liệu lên Atlas:** chạy một lần từ máy, trỏ `MONGODB_URI` tới Atlas.
   ```bash
   # macOS / Linux / Git Bash
   cd backend
   MONGODB_URI="mongodb+srv://..." SEED_PASSWORD="..." SEED_GV_PASSWORD="..." NODE_ENV=production node seed.js
   ```
   ```powershell
   # Windows PowerShell
   cd backend
   $env:MONGODB_URI="mongodb+srv://..."; $env:SEED_PASSWORD="..."; $env:SEED_GV_PASSWORD="..."; $env:NODE_ENV="production"; node seed.js
   ```
   Repo này công khai. Hãy đặt `SEED_PASSWORD` và `SEED_GV_PASSWORD` để bản online không dùng mật khẩu mặc định.
3. **Backend lên Render:** chọn **New → Web Service** và chọn repo, với các thiết lập:
   - **Root Directory:** `rbac-app/backend`
   - **Build Command:** `npm ci`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/healthz`

   Nếu `backend/` nằm ở gốc repo, có thể dùng **New → Blueprint** với file `render.yaml`.

   Khai báo các biến môi trường. Ô **Key** chỉ ghi tên biến, giá trị ghi vào ô **Value**. Không khai báo `PORT`, vì Render tự đặt.
   - `MONGODB_URI`
   - `JWT_SECRET`
   - `ACCESS_TOKEN_TTL=3600`
   - `CORS_ORIGINS=https://tranvietlinh.id.vn,http://127.0.0.1:5500,http://localhost:5500`

   Mỗi địa chỉ trong `CORS_ORIGINS` chỉ có giao thức và tên miền, không có đường dẫn hay dấu `/` ở cuối: ghi `https://tranvietlinh.id.vn`, không ghi `https://tranvietlinh.id.vn/rbac-app/`.
4. **Frontend:** sửa `API_BASE` trong `frontend/app.js` thành URL Render, rồi push lên nhánh `main`. Thư mục `rbac-app/` nằm trong repo GitHub Pages có tên miền riêng `tranvietlinh.id.vn` (file `CNAME`), nên trang được phục vụ tại `https://tranvietlinh.id.vn/rbac-app/`.

   Nếu tách dự án ra một repo riêng: vào **Settings → Pages → Source** chọn **GitHub Actions**. Workflow `.github/workflows/pages.yml` sẽ tự triển khai thư mục `frontend/`.

---

## Kiểm thử bằng Postman

1. Import `postman/RBAC.postman_collection.json` vào Postman.
2. Trong tab **Variables** của collection, đặt `baseUrl` (ví dụ `http://localhost:3001/api/v1` hoặc URL Render) và email/mật khẩu của 4 vai trò: super-admin, user-manager, auditor, member.
3. Chạy cả collection bằng **Collection Runner**, theo đúng thứ tự.

Thư mục `0-Setup` tự đăng nhập và tạo dữ liệu tạm (email có gắn `runId`), nên chạy lại nhiều lần không bị trùng.

Chạy bằng dòng lệnh:

```bash
npx newman run postman/RBAC.postman_collection.json \
  --env-var baseUrl=https://vietlinh.onrender.com/api/v1 \
  --env-var adminPassword=... --env-var managerPassword=... \
  --env-var auditorPassword=... --env-var memberPassword=...
```

---

## Cấu trúc thư mục

```
rbac-app/
├── index.html              Chuyển hướng tới frontend/
├── backend/
│   ├── .env.example        Mẫu biến môi trường (không có giá trị thật)
│   ├── server.js           Khởi tạo app, CORS, routes, xử lý lỗi, /healthz
│   ├── seed.js             Xóa và tạo lại dữ liệu mẫu
│   ├── seed-data.js        Dữ liệu mẫu: quyền, vai trò, người dùng
│   ├── models/             Permission, Role, User
│   ├── middleware/         auth.js (authenticate, requirePermission), load.js (loadUser, loadRole)
│   ├── routes/             auth.js, users.js, roles.js, permissions.js
│   └── utils/              http.js (fail, phân trang, view), rbac.js (chống leo thang quyền, giữ super-admin cuối)
├── frontend/
│   ├── index.html          Khung trang, nạp React/Axios từ CDN
│   ├── style.css           Giao diện
│   └── app.js              Mã React (JSX): gọi API, các trang và modal
├── postman/RBAC.postman_collection.json   T01–T24 kèm test tự động
├── render.yaml             Blueprint triển khai Backend lên Render
└── .github/workflows/pages.yml            Triển khai Frontend lên GitHub Pages (khi là repo riêng)
```

## API

Base URL `/api/v1`. Mọi endpoint trừ đăng nhập đều yêu cầu header `Authorization: Bearer <accessToken>`.

| Method | URI | Quyền cần có |
|---|---|---|
| POST | `/auth/tokens` | công khai |
| GET | `/me` | đã đăng nhập |
| GET, POST | `/users` | `users:read`, `users:create` |
| GET, PATCH, DELETE | `/users/:userId` | `users:read`, `users:update`, `users:delete` |
| GET | `/users/:userId/roles` | `users:read` |
| PUT, DELETE | `/users/:userId/roles/:roleId` | `roles:assign` |
| GET, POST | `/roles` | `roles:read`, `roles:create` |
| GET, PATCH, DELETE | `/roles/:roleId` | `roles:read`, `roles:update`, `roles:delete` |
| GET, PUT | `/roles/:roleId/permissions` | `roles:read`, `roles:update` |
| GET | `/permissions` | `permissions:read` |

Ví dụ đăng nhập:

```bash
curl -X POST http://localhost:3001/api/v1/auth/tokens \
  -H "Content-Type: application/json" \
  -d '{"grantType":"password","email":"gv.admin@rbac.local","password":"<mật khẩu>"}'
```

**Phần mở rộng:**
- Giới hạn đăng nhập sai (429 `TOO_MANY_ATTEMPTS`)
- `PATCH /me`, `PUT /me/password`
- `GET /users/:userId/permissions`: quyền hiệu lực và vai trò cấp quyền đó
- `GET /roles/:roleId/users`
- ETag/304 cho `GET /permissions`
