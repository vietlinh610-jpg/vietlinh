require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const Permission = require("./models/Permission");
const Role = require("./models/Role");
const User = require("./models/User");
const { PERMISSIONS, ROLES, USERS } = require("./seed-data");

(async () => {
  const placeholders = USERS.filter((u) => /[<>]/.test(u.email + u.fullName));
  if (placeholders.length && process.env.NODE_ENV === "production") {
    console.error("seed-data.js còn giá trị <...> chưa thay. Hãy điền thông tin thật trước khi seed bản online.");
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI);
  await Promise.all([Permission.deleteMany({}), Role.deleteMany({}), User.deleteMany({})]);
  await Promise.all([Permission.init(), Role.init(), User.init()]); // tạo unique index

  await Permission.insertMany(PERMISSIONS);
  const roles = await Role.insertMany(ROLES);
  const roleId = Object.fromEntries(roles.map((r) => [r.code, r._id]));

  // Tạo theo thứ tự NGƯỢC để người đầu mảng có createdAt mới nhất -> đứng đầu danh sách (sort -createdAt)
  for (const u of [...USERS].reverse()) {
    await User.create({
      email: u.email.replace(/[<>]/g, "").toLowerCase(),
      fullName: u.fullName,
      phone: u.phone ?? null,
      passwordHash: await bcrypt.hash(u.password, 10),
      roles: u.roles.map((code) => roleId[code]),
    });
    await new Promise((r) => setTimeout(r, 5)); // đảm bảo createdAt khác nhau
  }

  console.log(`Đã tạo ${PERMISSIONS.length} quyền, ${roles.length} vai trò, ${USERS.length} người dùng.`);
  if (placeholders.length) console.warn(`Cảnh báo: còn ${placeholders.length} người dùng mang giá trị <...> trong seed-data.js.`);
  await mongoose.disconnect();
})().catch(async (err) => {
  console.error("Seed lỗi:", err.message);
  await mongoose.disconnect();
  process.exit(1);
});
