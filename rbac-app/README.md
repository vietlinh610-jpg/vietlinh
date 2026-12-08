# IT4409 – Ex3 Fullstack RBAC

Ứng dụng quản lý người dùng và phân quyền theo vai trò (RBAC): Backend Node.js/Express 5 + MongoDB, Frontend React (CDN) + Axios.

| Thành phần | Bản online |
|---|---|
| Frontend | `https://<github-user>.github.io/<repo>/` |
| Backend – Base URL | `https://<ten-backend>.onrender.com/api/v1` |

## Cấu trúc thư mục

```
rbac-app/
├── backend/
│   ├── .env.example        Danh sách biến môi trường (không có giá trị thật)
│   ├── server.js           Khởi tạo app, CORS, routes, error handler
│   ├── seed.js             Xóa và tạo lại dữ liệu mẫu
│   ├── seed-data.js        Dữ liệu mẫu (SỬA FILE NÀY trước khi seed)
│   ├── models/             Permission, Role, User
│   ├── middleware/         auth.js (authenticate, requirePermission), load.js (loadUser, loadRole)
│   ├── routes/             auth.js, users.js, roles.js, permissions.js
│   └── utils/              http.js (fail, phân trang, view), rbac.js (chống leo thang, super-admin cuối)
├── frontend/index.html     Toàn bộ Frontend (React CDN)
├── postman/RBAC.postman_collection.json   T01–T24 kèm test tự động
├── render.yaml             Blueprint triển khai Backend lên Render
└── .github/workflows/pages.yml            Triển khai Frontend lên GitHub Pages
```

## Chạy ở máy local

```bash
cd backend
cp .env.example .env        # điền MONGODB_URI, JWT_SECRET
npm install
npm run seed                # xóa dữ liệu cũ của 3 collection rồi tạo lại
npm run dev                 # http://localhost:3001
```

Frontend: mở `frontend/index.html` bằng VS Code **Live Server** (`http://127.0.0.1:5500`). Không mở bằng `file://` (origin `null` bị CORS chặn).
Khi chạy trên `localhost`/`127.0.0.1`, Frontend tự gọi `http://localhost:3001/api/v1`; trên host khác, nó gọi URL trong hằng `API_BASE` (đầu thẻ `<script type="text/babel">`).

## Triển khai online

1. **MongoDB Atlas**: tạo cluster M0, database user (username/password = MSSV), *Network Access* → `0.0.0.0/0` (Render free không có IP tĩnh). Lấy chuỗi kết nối, thêm tên database `it4409_rbac`.
2. **Seed dữ liệu lên Atlas** (chạy một lần từ máy local):
   ```bash
   cd backend
   MONGODB_URI="mongodb+srv://..." SEED_PASSWORD="..." SEED_GV_PASSWORD="..." NODE_ENV=production node seed.js
   ```
3. **Backend – Render**: New → Blueprint → chọn repo (dùng `render.yaml`), hoặc New → Web Service với Root Directory `backend`, Build `npm ci`, Start `npm start`, Health check `/healthz`. Khai báo biến `MONGODB_URI`, `JWT_SECRET`, `CORS_ORIGINS=https://<github-user>.github.io,http://127.0.0.1:5500`.
   *Lưu ý:* origin **không có** đường dẫn và dấu `/` cuối — `https://<github-user>.github.io`, không phải `https://<github-user>.github.io/<repo>/`.
4. **Frontend – GitHub Pages**: sửa `API_BASE` trong `frontend/index.html` thành URL Render, push lên `main`. Repo → Settings → Pages → Source: **GitHub Actions**. Workflow `pages.yml` tự deploy thư mục `frontend/`.

## Kiểm thử bằng Postman

Import `postman/RBAC.postman_collection.json`. Trong tab *Variables* của collection, đặt `baseUrl` và 4 cặp email/mật khẩu (super-admin, user-manager, auditor, member), rồi chạy cả collection bằng **Collection Runner** theo thứ tự.
Thư mục `0-Setup` tự đăng nhập và tạo dữ liệu tạm (email có `runId`), nên chạy lại nhiều lần không bị trùng.

Chạy bằng dòng lệnh:

```bash
npx newman run postman/RBAC.postman_collection.json \
  --env-var baseUrl=https://<ten-backend>.onrender.com/api/v1 \
  --env-var adminPassword=... --env-var managerPassword=... \
  --env-var auditorPassword=... --env-var memberPassword=...
```

## API

Base URL `/api/v1`. Mọi endpoint trừ đăng nhập yêu cầu `Authorization: Bearer <accessToken>`.

| Method | URI | Permission |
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

Phần mở rộng: giới hạn đăng nhập sai (429 `TOO_MANY_ATTEMPTS`), `PATCH /me`, `PUT /me/password`, `GET /users/:userId/permissions` (quyền hiệu lực + nguồn gốc), `GET /roles/:roleId/users`, ETag/304 cho `GET /permissions`.
