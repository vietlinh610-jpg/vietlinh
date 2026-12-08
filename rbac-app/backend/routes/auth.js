const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { authenticate } = require("../middleware/auth");
const { fail, detail, notAllowedFields, isPlainObject, validationDetails, userView } = require("../utils/http");

const router = express.Router();
const ACCESS_TTL = Number(process.env.ACCESS_TOKEN_TTL || 3600);
const PASSWORD_RE = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

// ---- Mở rộng: giới hạn số lần đăng nhập sai (429) ----
// Bộ nhớ trong tiến trình: đủ cho 1 instance; nhiều instance cần Redis.
const MAX_FAILS = Number(process.env.LOGIN_MAX_FAILS || 5);
const WINDOW_MS = Number(process.env.LOGIN_WINDOW_MS || 15 * 60 * 1000);
const failedLogins = new Map(); // key: email|ip -> { count, first }

function tooManyAttempts(key) {
  const rec = failedLogins.get(key);
  if (!rec) return 0;
  if (Date.now() - rec.first > WINDOW_MS) {
    failedLogins.delete(key);
    return 0;
  }
  return rec.count >= MAX_FAILS ? Math.ceil((rec.first + WINDOW_MS - Date.now()) / 1000) : 0;
}
function recordFail(key) {
  const rec = failedLogins.get(key);
  if (!rec || Date.now() - rec.first > WINDOW_MS) failedLogins.set(key, { count: 1, first: Date.now() });
  else rec.count += 1;
}

// A1. POST /auth/tokens – Đăng nhập
router.post("/auth/tokens", async (req, res) => {
  const body = isPlainObject(req.body) ? req.body : {};
  const { grantType, email, password } = body;
  const details = [];
  if (grantType !== "password") details.push(detail("grantType", "UNSUPPORTED", "grantType phải là 'password'."));
  if (!email || typeof email !== "string") details.push(detail("email", "REQUIRED", "Thiếu email."));
  if (!password || typeof password !== "string") details.push(detail("password", "REQUIRED", "Thiếu mật khẩu."));
  if (details.length) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);

  const normalizedEmail = email.trim().toLowerCase();
  const key = `${normalizedEmail}|${req.ip}`;
  const retryAfter = tooManyAttempts(key);
  if (retryAfter) {
    res.set("Retry-After", String(retryAfter));
    return fail(res, 429, "TOO_MANY_ATTEMPTS", `Đăng nhập sai quá nhiều lần. Thử lại sau ${retryAfter} giây.`);
  }

  // Tài khoản deleted coi như không tồn tại (BR-08)
  const user = await User.findOne({ email: normalizedEmail, status: { $ne: "deleted" } }).select("+passwordHash");
  const ok = user && (await bcrypt.compare(password, user.passwordHash));
  if (!ok) {
    recordFail(key);
    return fail(res, 401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");
  }
  failedLogins.delete(key);

  // Đúng thông tin nhưng tài khoản bị khóa (BR-08)
  if (user.status === "locked") return fail(res, 403, "ACCOUNT_LOCKED", "Tài khoản đã bị khóa. Liên hệ quản trị viên.");

  user.lastLoginAt = new Date();
  await user.save();

  // Payload chỉ chứa sub – KHÔNG nhúng quyền vào token (BR-07)
  const accessToken = jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET, {
    expiresIn: ACCESS_TTL,
    algorithm: "HS256",
  });
  res.set("Cache-Control", "no-store");
  res.json({ tokenType: "Bearer", accessToken, expiresIn: ACCESS_TTL });
});

// M1. GET /me – Hồ sơ + quyền hiệu lực
router.get("/me", authenticate, (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ ...userView(req.user), permissions: [...req.permissions].sort() });
});

// Mở rộng: PATCH /me – tự sửa họ tên, số điện thoại (không đổi email/status/roles)
router.patch("/me", authenticate, async (req, res) => {
  if (!isPlainObject(req.body)) return fail(res, 400, "VALIDATION_ERROR", "Body phải là một đối tượng JSON.");
  const details = notAllowedFields(req.body, ["fullName", "phone"]);
  if (details.length) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);

  const user = req.user;
  if ("fullName" in req.body) user.fullName = req.body.fullName;
  if ("phone" in req.body) user.phone = req.body.phone === "" ? null : req.body.phone;
  const err = user.validateSync();
  if (err) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", validationDetails(err));
  await user.save();
  res.json({ ...userView(user), permissions: [...req.permissions].sort() });
});

// Mở rộng: PUT /me/password – đổi mật khẩu của chính mình
router.put("/me/password", authenticate, async (req, res) => {
  if (!isPlainObject(req.body)) return fail(res, 400, "VALIDATION_ERROR", "Body phải là một đối tượng JSON.");
  const { currentPassword, newPassword } = req.body;
  const details = notAllowedFields(req.body, ["currentPassword", "newPassword"]);
  if (typeof currentPassword !== "string" || !currentPassword)
    details.push(detail("currentPassword", "REQUIRED", "Thiếu mật khẩu hiện tại."));
  if (typeof newPassword !== "string" || !PASSWORD_RE.test(newPassword))
    details.push(detail("newPassword", "WEAK_PASSWORD", "Mật khẩu tối thiểu 8 ký tự, có chữ hoa, chữ số và ký tự đặc biệt."));
  if (details.length) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);

  const user = await User.findById(req.user._id).select("+passwordHash");
  // Sai mật khẩu hiện tại -> 400 (không dùng 401 để Frontend không bị đăng xuất)
  if (!(await bcrypt.compare(currentPassword, user.passwordHash)))
    return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", [
      detail("currentPassword", "INVALID_VALUE", "Mật khẩu hiện tại không đúng."),
    ]);
  user.passwordHash = await bcrypt.hash(newPassword, 10);
  await user.save();
  res.status(204).end();
});

module.exports = router;
