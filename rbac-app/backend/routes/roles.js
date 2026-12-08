const express = require("express");
const Role = require("../models/Role");
const User = require("../models/User");
const Permission = require("../models/Permission");
const { authenticate, requirePermission } = require("../middleware/auth");
const { loadRole } = require("../middleware/load");
const { missingPermissions } = require("../utils/rbac");
const {
  fail,
  detail,
  notAllowedFields,
  isPlainObject,
  validationDetails,
  parsePaging,
  parseSort,
  escapeRegex,
  pageMeta,
  roleView,
  userView,
  permissionView,
} = require("../utils/http");

const router = express.Router();
router.use(authenticate);

const badBody = (res) => fail(res, 400, "VALIDATION_ERROR", "Body phải là một đối tượng JSON.");

// Số người dùng (chưa bị xóa) đang mang role
const countUsers = (roleId) => User.countDocuments({ roles: roleId, status: { $ne: "deleted" } });

// Kiểm tra mảng mã quyền: đúng kiểu và tồn tại trong danh mục
async function checkPermissionList(perms) {
  if (!Array.isArray(perms) || !perms.every((p) => typeof p === "string"))
    return {
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Dữ liệu đầu vào không hợp lệ.",
      details: [detail("permissions", "INVALID_TYPE", "permissions phải là mảng mã quyền.")],
    };
  const known = new Set((await Permission.find({ code: { $in: perms } })).map((p) => p.code));
  const unknown = [...new Set(perms.filter((p) => !known.has(p)))];
  if (unknown.length)
    return {
      status: 400,
      code: "PERMISSION_NOT_FOUND",
      message: `Quyền không tồn tại: ${unknown.join(", ")}.`,
      details: unknown.map((p) => detail("permissions", "NOT_FOUND", `Quyền '${p}' không tồn tại.`)),
    };
  return null;
}
const sendCheck = (res, c) => fail(res, c.status, c.code, c.message, c.details);

// R1. GET /roles
router.get("/", requirePermission("roles:read"), async (req, res) => {
  const q = req.query;
  const details = [];
  const { page, limit } = parsePaging(q, details);
  const sort = parseSort(q.sort || "name", ["name", "code", "createdAt"], details);
  if (q.q !== undefined && typeof q.q !== "string") details.push(detail("q", "INVALID_VALUE", "q phải là chuỗi."));
  if (details.length) return fail(res, 400, "INVALID_QUERY_PARAMETER", "Tham số truy vấn không hợp lệ.", details);

  const filter = {};
  if (q.q && q.q.trim()) {
    const re = { $regex: escapeRegex(q.q.trim()), $options: "i" };
    filter.$or = [{ name: re }, { code: re }];
  }
  const [roles, totalItems] = await Promise.all([
    Role.find(filter).sort({ ...sort, _id: 1 }).skip((page - 1) * limit).limit(limit),
    Role.countDocuments(filter),
  ]);
  const counts = await Promise.all(roles.map((r) => countUsers(r._id)));
  res.json({ data: roles.map((r, i) => roleView(r, counts[i])), meta: pageMeta(page, limit, totalItems) });
});

// R2. POST /roles
router.post("/", requirePermission("roles:create"), async (req, res) => {
  if (!isPlainObject(req.body)) return badBody(res);
  const body = req.body;
  const details = notAllowedFields(body, ["code", "name", "description", "permissions"]);
  if (body.code !== undefined && typeof body.code !== "string")
    details.push(detail("code", "INVALID_TYPE", "code phải là chuỗi."));
  if (body.description !== undefined && body.description !== null && typeof body.description !== "string")
    details.push(detail("description", "INVALID_TYPE", "description phải là chuỗi."));
  const draft = new Role({
    code: body.code,
    name: body.name,
    description: body.description === "" ? null : body.description ?? null,
  });
  details.push(...validationDetails(draft.validateSync()));
  if (details.length) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);

  const perms = body.permissions === undefined ? [] : body.permissions;
  const check = await checkPermissionList(perms);
  if (check) return sendCheck(res, check);

  // Chống leo thang: chỉ được cấp cho vai trò những quyền mình có (BR-02)
  const missing = missingPermissions(perms, req.permissions);
  if (missing.length)
    return fail(res, 403, "PRIVILEGE_ESCALATION", `Không thể cấp quyền bạn không có: ${missing.join(", ")}.`);

  if (await Role.exists({ code: draft.code })) return fail(res, 409, "ROLE_CODE_EXISTS", "Mã vai trò đã tồn tại.");

  draft.permissions = [...new Set(perms)];
  await draft.save();
  res.status(201).location(`${req.baseUrl}/${draft._id}`).json(roleView(draft, 0));
});

// R3. GET /roles/:roleId
router.get("/:roleId", requirePermission("roles:read"), loadRole, async (req, res) => {
  res.json(roleView(req.role, await countUsers(req.role._id)));
});

// R4. PATCH /roles/:roleId – chỉ name, description
router.patch("/:roleId", requirePermission("roles:update"), loadRole, async (req, res) => {
  if (!isPlainObject(req.body)) return badBody(res);
  const details = notAllowedFields(req.body, ["name", "description"]);
  if (
    "description" in req.body &&
    req.body.description !== null &&
    typeof req.body.description !== "string"
  )
    details.push(detail("description", "INVALID_TYPE", "description phải là chuỗi."));
  if (details.length) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);

  const role = req.role;
  if ("name" in req.body) role.name = req.body.name;
  if ("description" in req.body) role.description = req.body.description === "" ? null : req.body.description;
  const err = role.validateSync();
  if (err) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", validationDetails(err));
  await role.save();
  res.json(roleView(role, await countUsers(role._id)));
});

// R5. DELETE /roles/:roleId
router.delete("/:roleId", requirePermission("roles:delete"), loadRole, async (req, res) => {
  if (req.role.isSystem) return fail(res, 409, "SYSTEM_ROLE_PROTECTED", "Không thể xóa vai trò hệ thống.");
  const inUse = await countUsers(req.role._id);
  if (inUse > 0)
    return fail(res, 409, "ROLE_IN_USE", `Vai trò đang được gán cho ${inUse} người dùng, không thể xóa.`);
  await req.role.deleteOne();
  res.status(204).end();
});

// RP1. GET /roles/:roleId/permissions
router.get("/:roleId/permissions", requirePermission("roles:read"), loadRole, async (req, res) => {
  const perms = await Permission.find({ code: { $in: req.role.permissions } }).sort({ resource: 1, code: 1 });
  res.json({ data: perms.map(permissionView), meta: { totalItems: perms.length } });
});

// RP2. PUT /roles/:roleId/permissions – thay toàn bộ bộ quyền
router.put("/:roleId/permissions", requirePermission("roles:update"), loadRole, async (req, res) => {
  const role = req.role;
  if (role.isSystem) return fail(res, 409, "SYSTEM_ROLE_PROTECTED", "Không thể đổi bộ quyền của vai trò hệ thống.");
  if (!isPlainObject(req.body)) return badBody(res);
  const details = notAllowedFields(req.body, ["permissions"]);
  if (!("permissions" in req.body)) details.push(detail("permissions", "REQUIRED", "Thiếu permissions."));
  if (details.length) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);

  const next = req.body.permissions;
  const check = await checkPermissionList(next);
  if (check) return sendCheck(res, check);

  // Chống leo thang trên phần thay đổi: quyền thêm vào và quyền bị bớt đi đều phải là quyền mình có
  const current = new Set(role.permissions);
  const wanted = new Set(next);
  const changed = [...[...wanted].filter((p) => !current.has(p)), ...[...current].filter((p) => !wanted.has(p))];
  const missing = missingPermissions(changed, req.permissions);
  if (missing.length)
    return fail(res, 403, "PRIVILEGE_ESCALATION", `Không thể thêm/bớt quyền bạn không có: ${missing.join(", ")}.`);

  role.permissions = [...wanted];
  await role.save();
  res.json(roleView(role, await countUsers(role._id)));
});

// Mở rộng: GET /roles/:roleId/users – người dùng đang mang vai trò
router.get("/:roleId/users", requirePermission("roles:read", "users:read"), loadRole, async (req, res) => {
  const details = [];
  const { page, limit } = parsePaging(req.query, details);
  if (details.length) return fail(res, 400, "INVALID_QUERY_PARAMETER", "Tham số truy vấn không hợp lệ.", details);
  const filter = { roles: req.role._id, status: { $ne: "deleted" } };
  const [items, totalItems] = await Promise.all([
    User.find(filter).sort({ fullName: 1, _id: 1 }).skip((page - 1) * limit).limit(limit).populate("roles"),
    User.countDocuments(filter),
  ]);
  res.json({ data: items.map(userView), meta: pageMeta(page, limit, totalItems) });
});

module.exports = router;
