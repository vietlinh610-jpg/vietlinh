const Role = require("../models/Role");
const User = require("../models/User");

const SUPER_ADMIN_CODE = "super-admin";

// Những quyền trong danh sách mà người gọi KHÔNG có (dùng chống leo thang đặc quyền – BR-02)
const missingPermissions = (codes, myPermissions) => [...new Set(codes)].filter((c) => !myPermissions.has(c));

// user có phải super-admin active cuối cùng không (BR-04)
async function isLastSuperAdmin(user) {
  if (user.status !== "active") return false;
  const sa = await Role.findOne({ code: SUPER_ADMIN_CODE });
  if (!sa || !user.roles.some((r) => String(r._id || r) === String(sa._id))) return false;
  const others = await User.countDocuments({ _id: { $ne: user._id }, status: "active", roles: sa._id });
  return others === 0;
}

const isSuperAdminRole = (role) => role.code === SUPER_ADMIN_CODE;

module.exports = { missingPermissions, isLastSuperAdmin, isSuperAdminRole };
