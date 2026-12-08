
const P = process.env.SEED_PASSWORD || "Admin@2026";
const GV = process.env.SEED_GV_PASSWORD || "Teacher@2026";

const PERMISSIONS = [
  ["users:read", "Xem danh sách và chi tiết người dùng"],
  ["users:create", "Tạo người dùng"],
  ["users:update", "Sửa thông tin, khóa/mở khóa người dùng"],
  ["users:delete", "Xóa người dùng"],
  ["roles:read", "Xem vai trò và quyền của vai trò"],
  ["roles:create", "Tạo vai trò"],
  ["roles:update", "Sửa vai trò, thay bộ quyền của vai trò"],
  ["roles:delete", "Xóa vai trò"],
  ["roles:assign", "Gán / gỡ vai trò cho người dùng"],
  ["permissions:read", "Xem danh mục quyền"],
].map(([code, description]) => ({ code, resource: code.split(":")[0], action: code.split(":")[1], description }));

// Ma trận quyền mục II.1.5
const ROLES = [
  {
    code: "super-admin",
    name: "Quản trị viên tối cao",
    description: "Toàn quyền hệ thống",
    isSystem: true,
    permissions: PERMISSIONS.map((p) => p.code),
  },
  {
    code: "user-manager",
    name: "Quản lý người dùng",
    description: "Quản lý tài khoản và gán vai trò",
    isSystem: true,
    permissions: ["users:read", "users:create", "users:update", "roles:read", "roles:assign", "permissions:read"],
  },
  {
    code: "auditor",
    name: "Kiểm toán viên",
    description: "Chỉ xem người dùng, vai trò, danh mục quyền",
    isSystem: true,
    permissions: ["users:read", "roles:read", "permissions:read"],
  },
  { code: "member", name: "Thành viên", description: "Người dùng thông thường", isSystem: true, permissions: [] },
  {
    code: "tro-giang",
    name: "Trợ giảng",
    description: "Hỗ trợ xem danh sách người dùng",
    isSystem: false,
    permissions: ["users:read", "roles:read"],
  },
];

// Thứ tự trong mảng = thứ tự hiển thị trên trang Người dùng (sắp xếp mặc định -createdAt)
const USERS = [
  { email: "20235364@sis.hust.edu.vn", fullName: "Trần Viết Linh", phone: "+84912345677", password: P, roles: ["super-admin"] },
  { email: "2023aaaa@sis.hust.edu.vn", fullName: "User A", phone: "+84912345678", password: P, roles: ["user-manager"] },
  { email: "2023bbbb@sis.hust.edu.vn", fullName: "User B", phone: "+84912345679", password: P, roles: ["auditor"] },
  // 3. Các bạn ngồi xung quanh – member (1 bạn có thêm vai trò tự tạo tro-giang)
  { email: "2023cccc@sis.hust.edu.vn", fullName: "User C", phone: "+84912345680", password: P, roles: ["member", "tro-giang"] },
  { email: "2023dddd@sis.hust.edu.vn", fullName: "User D", phone: "+84912345681", password: P, roles: ["member"] },
  { email: "2023eeee@sis.hust.edu.vn", fullName: "User E", phone: "+84912345682", password: P, roles: ["member"] },

  { email: "gv.admin@rbac.local", fullName: "Giảng viên Super Admin", phone: "+84912345660", password: GV, roles: ["super-admin"] },
  { email: "gv.manager@rbac.local", fullName: "Giảng viên User Manager", phone: "+84912345661", password: GV, roles: ["user-manager"] },
  { email: "gv.auditor@rbac.local", fullName: "Giảng viên Auditor", phone: "+84912345662", password: GV, roles: ["auditor"] },
  { email: "gv.member@rbac.local", fullName: "Giảng viên Member", phone: "+84912345663", password: GV, roles: ["member"] },
];

module.exports = { PERMISSIONS, ROLES, USERS };
