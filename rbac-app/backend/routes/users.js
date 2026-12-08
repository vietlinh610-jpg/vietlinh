const express = require("express");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const Role = require("../models/Role");
const { authenticate, requirePermission } = require("../middleware/auth");
const { loadUser, loadRole } = require("../middleware/load");
const { missingPermissions, isLastSuperAdmin, isSuperAdminRole } = require("../utils/rbac");
const {
  fail,
  detail,
  notAllowedFields,
  isPlainObject,
  isObjectId,
  validationDetails,
  parsePaging,
  parseSort,
  escapeRegex,
  pageMeta,
  userView,
  roleSummary,
} = require("../utils/http");

const router = express.Router();
router.use(authenticate); // mọi endpoint dưới đây đều cần đăng nhập

const PASSWORD_RE = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
const isSelf = (req) => String(req.target._id) === String(req.user._id);
const badBody = (res) => fail(res, 400, "VALIDATION_ERROR", "Body phải là một đối tượng JSON.");

// U1. GET /users – danh sách, tìm kiếm, lọc, sắp xếp, phân trang
router.get("/", requirePermission("users:read"), async (req, res) => {
  const q = req.query;
  const details = [];
  const { page, limit } = parsePaging(q, details);
  const sort = parseSort(q.sort || "-createdAt", ["fullName", "email", "createdAt", "lastLoginAt"], details);
  if (q.status !== undefined && !["active", "locked"].includes(q.status))
    details.push(detail("status", "INVALID_VALUE", "status phải là active hoặc locked."));
  if (q.roleId !== undefined && !isObjectId(q.roleId))
    details.push(detail("roleId", "INVALID_VALUE", "roleId phải là ObjectId hợp lệ."));
  if (q.q !== undefined && (typeof q.q !== "string" || q.q.trim().length < 2))
    details.push(detail("q", "TOO_SHORT", "Từ khóa tìm kiếm phải có tối thiểu 2 ký tự."));
  if (details.length) return fail(res, 400, "INVALID_QUERY_PARAMETER", "Tham số truy vấn không hợp lệ.", details);

  const filter = { status: q.status || { $ne: "deleted" } };
  if (q.roleId) filter.roles = q.roleId; // mảng chứa phần tử roleId
  if (q.q) {
    const re = { $regex: escapeRegex(q.q.trim()), $options: "i" };
    filter.$or = [{ fullName: re }, { email: re }];
  }

  const [items, totalItems] = await Promise.all([
    User.find(filter)
      .sort({ ...sort, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("roles"),
    User.countDocuments(filter),
  ]);
  res.json({ data: items.map(userView), meta: pageMeta(page, limit, totalItems) });
});

// U2. POST /users – tạo người dùng
router.post("/", requirePermission("users:create"), async (req, res) => {
  if (!isPlainObject(req.body)) return badBody(res);
  const body = req.body;

  // 1. Allow-list + kiểm tra định dạng
  const details = notAllowedFields(body, ["email", "fullName", "phone", "password", "roleIds"]);
  if (body.password === undefined || body.password === null || body.password === "")
    details.push(detail("password", "REQUIRED", "Mật khẩu không được để trống."));
  else if (typeof body.password !== "string" || !PASSWORD_RE.test(body.password))
    details.push(detail("password", "WEAK_PASSWORD", "Mật khẩu tối thiểu 8 ký tự, có chữ hoa, chữ số và ký tự đặc biệt."));
  if (body.roleIds !== undefined && (!Array.isArray(body.roleIds) || !body.roleIds.every(isObjectId)))
    details.push(detail("roleIds", "INVALID_VALUE", "roleIds phải là mảng ObjectId hợp lệ."));

  // Chạy validator của schema ngay để trả đủ lỗi các trường trong một lần
  const draft = new User({
    email: body.email,
    fullName: body.fullName,
    phone: body.phone === "" ? null : body.phone ?? null,
    passwordHash: "pending",
  });
  details.push(...validationDetails(draft.validateSync()));
  if (details.length) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);

  // 2. Vai trò: có roleIds -> cần roles:assign, mọi role phải tồn tại, không vượt quyền người gọi (BR-02)
  let roles;
  const roleIds = [...new Set(body.roleIds || [])];
  if (roleIds.length) {
    if (!req.permissions.has("roles:assign"))
      return fail(res, 403, "FORBIDDEN", "Gán vai trò khi tạo người dùng cần quyền roles:assign.");
    roles = await Role.find({ _id: { $in: roleIds } });
    if (roles.length !== roleIds.length) return fail(res, 400, "ROLE_NOT_FOUND", "Có vai trò không tồn tại trong roleIds.");
    const missing = missingPermissions(roles.flatMap((r) => r.permissions), req.permissions);
    if (missing.length)
      return fail(res, 403, "PRIVILEGE_ESCALATION", `Không thể gán vai trò có quyền bạn không có: ${missing.join(", ")}.`);
  } else {
    roles = await Role.find({ code: "member" }); // mặc định
  }

  // 3. Email trùng (kể cả tài khoản đã xóa mềm – BR-01). Unique index là lưới an toàn.
  if (await User.exists({ email: draft.email })) return fail(res, 409, "EMAIL_ALREADY_EXISTS", "Email đã được sử dụng.");

  // 4. Tạo
  draft.passwordHash = await bcrypt.hash(body.password, 10);
  draft.roles = roles.map((r) => r._id);
  await draft.save();
  await draft.populate("roles");
  res.status(201).location(`${req.baseUrl}/${draft._id}`).json(userView(draft));
});

// U3. GET /users/:userId
router.get("/:userId", requirePermission("users:read"), loadUser, (req, res) => res.json(userView(req.target)));

// U4. PATCH /users/:userId – cập nhật một phần, khóa/mở khóa
router.patch("/:userId", requirePermission("users:update"), loadUser, async (req, res) => {
  if (!isPlainObject(req.body)) return badBody(res);
  const body = req.body;
  const user = req.target;

  const details = notAllowedFields(body, ["fullName", "phone", "email", "status"]);
  if ("status" in body && !["active", "locked"].includes(body.status))
    details.push(detail("status", "INVALID_VALUE", "status chỉ nhận active hoặc locked."));
  if (details.length) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);

  // Chỉ gán những trường có trong body – trường không gửi giữ nguyên
  for (const k of ["fullName", "phone", "email", "status"]) if (k in body) user[k] = body[k];
  if (user.phone === "") user.phone = null;
  const err = user.validateSync();
  if (err) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", validationDetails(err));

  if (user.isModified("status") && user.status === "locked") {
    if (isSelf(req)) return fail(res, 403, "SELF_ACTION_FORBIDDEN", "Bạn không thể tự khóa tài khoản của mình.");
    // isLastSuperAdmin cần trạng thái trước khi đổi
    const before = { _id: user._id, roles: user.roles, status: "active" };
    if (await isLastSuperAdmin(before))
      return fail(res, 409, "LAST_SUPER_ADMIN", "Không thể khóa super-admin đang hoạt động cuối cùng.");
  }
  if (user.isModified("email") && (await User.exists({ email: user.email, _id: { $ne: user._id } })))
    return fail(res, 409, "EMAIL_ALREADY_EXISTS", "Email đã được sử dụng.");

  await user.save(); // save() chạy lại validator của schema
  res.json(userView(user));
});

// U5. DELETE /users/:userId – xóa mềm
router.delete("/:userId", requirePermission("users:delete"), loadUser, async (req, res) => {
  if (isSelf(req)) return fail(res, 403, "SELF_ACTION_FORBIDDEN", "Bạn không thể tự xóa tài khoản của mình.");
  if (await isLastSuperAdmin(req.target))
    return fail(res, 409, "LAST_SUPER_ADMIN", "Không thể xóa super-admin đang hoạt động cuối cùng.");
  req.target.status = "deleted";
  await req.target.save();
  res.status(204).end();
});

// UR1. GET /users/:userId/roles
router.get("/:userId/roles", requirePermission("users:read"), loadUser, (req, res) => {
  const data = req.target.roles.filter(Boolean).map(roleSummary);
  res.json({ data, meta: { totalItems: data.length } });
});

// Mở rộng: GET /users/:userId/permissions – quyền hiệu lực và nguồn gốc
router.get("/:userId/permissions", requirePermission("users:read"), loadUser, (req, res) => {
  const map = new Map();
  for (const r of req.target.roles.filter(Boolean))
    for (const p of r.permissions) map.set(p, [...(map.get(p) || []), roleSummary(r)]);
  const data = [...map.keys()].sort().map((code) => ({ code, grantedBy: map.get(code) }));
  res.json({ data, meta: { totalItems: data.length } });
});

// UR2. PUT /users/:userId/roles/:roleId – gán vai trò (idempotent)
router.put("/:userId/roles/:roleId", requirePermission("roles:assign"), loadUser, loadRole, async (req, res) => {
  const missing = missingPermissions(req.role.permissions, req.permissions);
  if (missing.length)
    return fail(res, 403, "PRIVILEGE_ESCALATION", `Không thể gán vai trò '${req.role.code}' vì bạn không có quyền: ${missing.join(", ")}.`);
  await User.updateOne({ _id: req.target._id }, { $addToSet: { roles: req.role._id } }); // không tạo bản trùng
  res.status(204).end();
});

// UR3. DELETE /users/:userId/roles/:roleId – gỡ vai trò (idempotent)
router.delete("/:userId/roles/:roleId", requirePermission("roles:assign"), loadUser, loadRole, async (req, res) => {
  if (isSelf(req)) return fail(res, 403, "SELF_ACTION_FORBIDDEN", "Bạn không thể tự gỡ vai trò của mình.");
  const missing = missingPermissions(req.role.permissions, req.permissions);
  if (missing.length)
    return fail(res, 403, "PRIVILEGE_ESCALATION", `Không thể gỡ vai trò '${req.role.code}' vì bạn không có quyền: ${missing.join(", ")}.`);
  if (isSuperAdminRole(req.role) && (await isLastSuperAdmin(req.target)))
    return fail(res, 409, "LAST_SUPER_ADMIN", "Không thể gỡ vai trò super-admin khỏi super-admin đang hoạt động cuối cùng.");
  await User.updateOne({ _id: req.target._id }, { $pull: { roles: req.role._id } });
  res.status(204).end();
});

module.exports = router;
