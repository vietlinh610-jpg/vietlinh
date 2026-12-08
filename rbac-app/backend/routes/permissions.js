const express = require("express");
const Permission = require("../models/Permission");
const { authenticate, requirePermission } = require("../middleware/auth");
const { fail, detail, permissionView } = require("../utils/http");

const router = express.Router();
router.use(authenticate);

// P1. GET /permissions – danh mục quyền (chỉ đọc).
// Express tự sinh ETag cho res.json và trả 304 khi If-None-Match khớp (mở rộng ETag/304).
router.get("/", requirePermission("permissions:read"), async (req, res) => {
  const { resource } = req.query;
  if (resource !== undefined && (typeof resource !== "string" || !/^[a-z]+$/.test(resource)))
    return fail(res, 400, "INVALID_QUERY_PARAMETER", "Tham số truy vấn không hợp lệ.", [
      detail("resource", "INVALID_VALUE", "resource chỉ gồm chữ thường, ví dụ users."),
    ]);
  const filter = resource ? { resource } : {};
  const items = await Permission.find(filter).sort({ resource: 1, code: 1 });
  res.set("Cache-Control", "private, no-cache"); // cho phép cache nhưng phải hỏi lại server (ETag)
  res.json({ data: items.map(permissionView), meta: { totalItems: items.length } });
});

module.exports = router;
