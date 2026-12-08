const { useState, useEffect, useCallback, useRef } = React;

const API_BASE = ["localhost", "127.0.0.1"].includes(location.hostname)
  ? "http://localhost:3001/api/v1"
  : "https://vietlinh.onrender.com/api/v1";

const TOKEN_KEY = "rbac_token";
const getToken = () => sessionStorage.getItem(TOKEN_KEY);
const setToken = (t) => (t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY));

const api = axios.create({ baseURL: API_BASE, timeout: 10000 });

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (error) => {
    if (!error.response) {
      return Promise.reject({
        status: 0, code: "NETWORK_ERROR", details: [],
        message: error.code === "ECONNABORTED" ? "Máy chủ phản hồi quá lâu." : "Không kết nối được máy chủ (kiểm tra server, mạng hoặc CORS).",
      });
    }
    const { status, data } = error.response;
    const err = {
      status,
      code: data?.error?.code || `HTTP_${status}`,
      message: data?.error?.message || `Lỗi ${status}`,
      details: data?.error?.details || [],
    };
    if (status === 401 && !error.config.url.endsWith("/auth/tokens")) {
      setToken(null);
      window.dispatchEvent(new Event("auth:expired"));
    }
    return Promise.reject(err);
  }
);

const can = (me, perm) => !!me && me.permissions.includes(perm);
const sameId = (a, b) => String(a) === String(b);
const missingOf = (me, perms) => perms.filter((p) => !me.permissions.includes(p));

const EMAIL_RE = /^\S+@\S+\.\S+$/;
const PHONE_RE = /^\+[1-9]\d{7,14}$/;
const PASSWORD_RE = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
const ROLE_CODE_RE = /^[a-z][a-z0-9-]{2,49}$/;

const fieldErrorsOf = (err) => {
  const out = {};
  (err.details || []).forEach((d) => { if (d.field && !out[d.field]) out[d.field] = d.message; });
  return out;
};

const AVATAR_COLORS = ["#6366f1", "#0ea5e9", "#14b8a6", "#f59e0b", "#ec4899", "#8b5cf6", "#ef4444", "#22c55e"];
function Avatar({ name = "", size }) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letter = (words[words.length - 1] || "?")[0].toUpperCase();
  const hash = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return <span className={`avatar ${size || ""}`} style={{ background: AVATAR_COLORS[hash % AVATAR_COLORS.length] }} aria-hidden="true">{letter}</span>;
}

function App() {
  const [me, setMe] = useState(null);
  const [checking, setChecking] = useState(!!getToken());
  const [tab, setTab] = useState("users");
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  const notify = useCallback((type, text) => {
    setToast({ type, text });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const loadMe = useCallback(async () => {
    const { data } = await api.get("/me");
    setMe(data);
    return data;
  }, []);

  useEffect(() => {
    if (!getToken()) return;
    (async () => {
      try { await loadMe(); } catch (e) {}
      finally { setChecking(false); }
    })();
  }, [loadMe]);

  useEffect(() => {
    const onExpired = () => { setMe(null); notify("error", "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."); };
    window.addEventListener("auth:expired", onExpired);
    return () => window.removeEventListener("auth:expired", onExpired);
  }, [notify]);

  const logout = () => { setToken(null); setMe(null); setTab("users"); };

  if (checking) return <div className="container loading"><span className="spinner" />Đang tải…</div>;

  const tabs = [
    can(me, "users:read") && { key: "users", label: "Người dùng" },
    can(me, "roles:read") && { key: "roles", label: "Vai trò" },
    me && { key: "me", label: "Hồ sơ của tôi" },
  ].filter(Boolean);
  const current = tabs.some((t) => t.key === tab) ? tab : tabs[0]?.key;

  return (
    <div className="container">
      {!me ? (
        <LoginPage onLoggedIn={loadMe} />
      ) : (
        <>
          <div className="header">
            <div className="brand">
              <span className="logo" aria-hidden="true">🛡</span>
              <div>
                <h1>Quản lý Người dùng &amp; Phân quyền</h1>
                <div className="muted">{me.roles.map((r) => <span key={r.id} className="badge">{r.name}</span>)}</div>
              </div>
            </div>
            <div className="user">
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Avatar name={me.fullName} />
                <div className="user-info">
                  <div className="name">{me.fullName}</div>
                  <div className="muted">{me.email}</div>
                </div>
              </div>
              <button onClick={logout}>Đăng xuất</button>
            </div>
          </div>
          <div className="tabs">
            {tabs.map((t) => (
              <button key={t.key} className={current === t.key ? "active" : ""} onClick={() => setTab(t.key)}>{t.label}</button>
            ))}
          </div>
          {current === "users" && <UsersPage me={me} notify={notify} reloadMe={loadMe} />}
          {current === "roles" && <RolesPage me={me} notify={notify} reloadMe={loadMe} />}
          {current === "me" && <MyProfile me={me} notify={notify} reloadMe={loadMe} />}
        </>
      )}
      {toast && (
        <div className={`toast ${toast.type}`} role="status">
          <span aria-hidden="true">{toast.type === "success" ? "✓" : "⚠"}</span>
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}

function LoginPage({ onLoggedIn }) {
  const [form, setForm] = useState({ email: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.email.trim() || !form.password) return setError("Vui lòng nhập email và mật khẩu.");
    setLoading(true);
    setError("");
    try {
      const { data } = await api.post("/auth/tokens", { grantType: "password", email: form.email.trim(), password: form.password });
      setToken(data.accessToken);
      await onLoggedIn();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="login" onSubmit={handleSubmit}>
      <div className="brand">
        <span className="logo" aria-hidden="true">🛡</span>
        <div>
          <h1>Đăng nhập</h1>
          <div className="muted">Hệ thống Quản lý Người dùng &amp; Phân quyền</div>
        </div>
      </div>
      <label htmlFor="email">Email</label>
      <input id="email" name="email" type="email" autoComplete="username" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
      <label htmlFor="password">Mật khẩu</label>
      <input id="password" name="password" type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
      {error && <p className="error">{error}</p>}
      <button className="primary" type="submit" disabled={loading}>{loading ? "Đang đăng nhập…" : "Đăng nhập"}</button>
    </form>
  );
}

function UsersPage({ me, notify, reloadMe }) {
  const [users, setUsers] = useState([]);
  const [meta, setMeta] = useState({ page: 1, limit: 5, totalItems: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(5);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [roleId, setRoleId] = useState("");
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(undefined);
  const [assigning, setAssigning] = useState(null);

  const handleError = useCallback((err) => {
    notify("error", err.message);
    if (err.status === 403) reloadMe().catch(() => {});
  }, [notify, reloadMe]);

  const fetchUsers = useCallback(async () => {
    const params = { page, limit, sort: "-createdAt" };
    if (search.trim().length >= 2) params.q = search.trim();
    if (status) params.status = status;
    if (roleId) params.roleId = roleId;
    setLoading(true);
    try {
      const { data } = await api.get("/users", { params });
      setUsers(data.data);
      setMeta(data.meta);
      if (page > data.meta.totalPages) setPage(data.meta.totalPages);
    } catch (err) {
      handleError(err);
    } finally {
      setLoading(false);
    }
  }, [page, limit, search, status, roleId, handleError]);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  const fetchRoles = useCallback(async () => {
    if (!can(me, "roles:read")) return setRoles([]);
    try {
      const { data } = await api.get("/roles", { params: { limit: 100 } });
      setRoles(data.data);
    } catch (err) { handleError(err); }
  }, [me, handleError]);
  useEffect(() => { fetchRoles(); }, [fetchRoles]);

  const changeFilter = (setter) => (value) => { setter(value); setPage(1); };

  const afterMutationError = (err) => {
    handleError(err);
    if (err.status === 404) fetchUsers();
  };

  const toggleLock = async (user) => {
    const next = user.status === "locked" ? "active" : "locked";
    try {
      await api.patch(`/users/${user.id}`, { status: next });
      notify("success", `${next === "locked" ? "Đã khóa" : "Đã mở khóa"} tài khoản ${user.fullName}.`);
    } catch (err) { afterMutationError(err); }
    fetchUsers();
  };

  const deleteUser = async (user) => {
    if (!window.confirm(`Bạn có chắc muốn xóa "${user.fullName}"?`)) return;
    try {
      await api.delete(`/users/${user.id}`);
      notify("success", `Đã xóa người dùng ${user.fullName}.`);
    } catch (err) { afterMutationError(err); }
    fetchUsers();
  };

  return (
    <div>
      <div className="toolbar">
        <SearchBar onSearch={changeFilter(setSearch)} />
        <select aria-label="Lọc trạng thái" value={status} onChange={(e) => changeFilter(setStatus)(e.target.value)}>
          <option value="">Tất cả trạng thái</option>
          <option value="active">Hoạt động</option>
          <option value="locked">Đã khóa</option>
        </select>
        {can(me, "roles:read") && (
          <select aria-label="Lọc vai trò" value={roleId} onChange={(e) => changeFilter(setRoleId)(e.target.value)}>
            <option value="">Tất cả vai trò</option>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        )}
        {can(me, "users:create") && <button className="primary" onClick={() => setEditing(null)}>＋ Thêm người dùng</button>}
      </div>
      <UserTable users={users} me={me} offset={(meta.page - 1) * meta.limit} loading={loading}
        onEdit={setEditing} onAssign={setAssigning} onToggleLock={toggleLock} onDelete={deleteUser} />
      <Pagination meta={meta} limit={limit} onPageChange={setPage} onLimitChange={changeFilter(setLimit)} />
      {editing !== undefined && (
        <UserModal user={editing} roles={roles} me={me} notify={notify}
          onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); fetchUsers(); fetchRoles(); }} />
      )}
      {assigning && (
        <RoleAssignModal user={assigning} roles={roles} me={me} notify={notify}
          onClose={() => setAssigning(null)}
          onSaved={() => { setAssigning(null); fetchUsers(); fetchRoles(); if (sameId(assigning.id, me.id)) reloadMe().catch(() => {}); }} />
      )}
    </div>
  );
}

function SearchBar({ onSearch }) {
  const [input, setInput] = useState("");
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const timer = setTimeout(() => onSearch(input), 400);
    return () => clearTimeout(timer);
  }, [input]);
  return <input aria-label="Tìm kiếm" placeholder="Tìm theo họ tên, email (tối thiểu 2 ký tự)…" value={input} onChange={(e) => setInput(e.target.value)} />;
}

function UserTable({ users, me, offset, loading, onEdit, onAssign, onToggleLock, onDelete }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>STT</th><th>Họ tên</th><th>Email</th><th>Vai trò</th><th>Trạng thái</th><th>Thao tác</th></tr>
        </thead>
        <tbody>
          {users.length === 0 ? (
            <tr><td colSpan="6" className="empty">{loading ? "Đang tải…" : "Không có người dùng nào phù hợp"}</td></tr>
          ) : users.map((u, i) => {
            const isSelf = sameId(u.id, me.id);
            return (
              <tr key={u.id}>
                <td className="num">{offset + i + 1}</td>
                <td>
                  <div className="person">
                    <Avatar name={u.fullName} />
                    <span className="name">{u.fullName}{isSelf && <span className="you">bạn</span>}</span>
                  </div>
                </td>
                <td>{u.email}</td>
                <td>{u.roles.length ? u.roles.map((r) => <span key={r.id} className="badge">{r.name}</span>) : <span className="muted">—</span>}</td>
                <td><span className={`badge ${u.status}`}>{u.status === "locked" ? "Đã khóa" : "Hoạt động"}</span></td>
                <td>
                  <div className="actions">
                    {can(me, "users:update") && <button className="sm" onClick={() => onEdit(u)}>Sửa</button>}
                    {can(me, "roles:assign") && can(me, "roles:read") && <button className="sm" onClick={() => onAssign(u)}>Vai trò</button>}
                    {can(me, "users:update") && (
                      <button className="sm" disabled={isSelf} title={isSelf ? "Không thể tự khóa tài khoản của mình" : ""} onClick={() => onToggleLock(u)}>
                        {u.status === "locked" ? "Mở khóa" : "Khóa"}
                      </button>
                    )}
                    {can(me, "users:delete") && (
                      <button className="sm danger" disabled={isSelf} title={isSelf ? "Không thể tự xóa tài khoản của mình" : ""} onClick={() => onDelete(u)}>Xóa</button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Pagination({ meta, limit, onPageChange, onLimitChange }) {
  return (
    <div className="pagination">
      <div className="muted">
        Hiển thị:{" "}
        <select aria-label="Số dòng mỗi trang" value={limit} onChange={(e) => onLimitChange(Number(e.target.value))}>
          {[5, 10, 20].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>{" "}
        dòng/trang · Tổng {meta.totalItems}
      </div>
      <div className="pager">
        <button className="sm" disabled={meta.page <= 1} onClick={() => onPageChange(meta.page - 1)}>‹ Trước</button>
        <span className="muted">Trang <b>{meta.page}</b> / {meta.totalPages}</span>
        <button className="sm" disabled={meta.page >= meta.totalPages} onClick={() => onPageChange(meta.page + 1)}>Sau ›</button>
      </div>
    </div>
  );
}

function UserModal({ user, roles, me, notify, onClose, onSaved }) {
  const isNew = !user;
  const [form, setForm] = useState({
    email: user?.email || "", fullName: user?.fullName || "", phone: user?.phone || "", password: "", roleIds: [],
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const showRoles = isNew && can(me, "roles:assign") && roles.length > 0;

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const toggleRole = (id) => setForm({ ...form, roleIds: form.roleIds.includes(id) ? form.roleIds.filter((x) => x !== id) : [...form.roleIds, id] });

  const validate = () => {
    const e = {};
    if (!form.email.trim()) e.email = "Email không được để trống";
    else if (!EMAIL_RE.test(form.email.trim())) e.email = "Email không hợp lệ";
    if (form.fullName.trim().length < 2) e.fullName = "Họ tên phải có ít nhất 2 ký tự";
    else if (form.fullName.trim().length > 100) e.fullName = "Họ tên tối đa 100 ký tự";
    if (form.phone.trim() && !PHONE_RE.test(form.phone.trim())) e.phone = "Số điện thoại dạng +84912345678";
    if (isNew) {
      if (!form.password) e.password = "Mật khẩu không được để trống";
      else if (!PASSWORD_RE.test(form.password)) e.password = "Tối thiểu 8 ký tự, có chữ hoa, chữ số và ký tự đặc biệt";
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async (ev) => {
    ev.preventDefault();
    if (!validate()) return;
    const clean = { email: form.email.trim().toLowerCase(), fullName: form.fullName.trim(), phone: form.phone.trim() || null };
    setSaving(true);
    try {
      if (isNew) {
        const body = { ...clean, password: form.password };
        if (form.roleIds.length) body.roleIds = form.roleIds;
        await api.post("/users", body);
      } else {
        const changed = Object.fromEntries(Object.entries(clean).filter(([k, v]) => v !== (user[k] ?? null)));
        if (Object.keys(changed).length) await api.patch(`/users/${user.id}`, changed);
      }
      notify("success", isNew ? "Tạo người dùng thành công." : "Cập nhật người dùng thành công.");
      onSaved();
    } catch (err) {
      const fe = fieldErrorsOf(err);
      if (err.code === "EMAIL_ALREADY_EXISTS") fe.email = err.message;
      if (fe.roleIds && !showRoles) delete fe.roleIds;
      setErrors(fe);
      if (!Object.keys(fe).length) notify("error", err.message);
      if (err.status === 404) onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal-content" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit} noValidate>
        <div className="modal-head">
          <h3>{isNew ? "Thêm người dùng" : `Sửa người dùng`}</h3>
          <button type="button" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        <label htmlFor="u-email">Email *</label>
        <input id="u-email" value={form.email} onChange={set("email")} />
        {errors.email && <p className="error">{errors.email}</p>}
        <label htmlFor="u-name">Họ tên *</label>
        <input id="u-name" value={form.fullName} onChange={set("fullName")} />
        {errors.fullName && <p className="error">{errors.fullName}</p>}
        <label htmlFor="u-phone">Số điện thoại</label>
        <input id="u-phone" placeholder="+84912345678" value={form.phone} onChange={set("phone")} />
        {errors.phone && <p className="error">{errors.phone}</p>}
        {isNew && (
          <>
            <label htmlFor="u-pass">Mật khẩu *</label>
            <input id="u-pass" type="password" autoComplete="new-password" value={form.password} onChange={set("password")} />
            {errors.password && <p className="error">{errors.password}</p>}
          </>
        )}
        {showRoles && (
          <>
            <label>Vai trò <span className="muted">(không chọn → mặc định Thành viên)</span></label>
            {roles.map((r) => {
              const missing = missingOf(me, r.permissions);
              return (
                <label key={r.id} className="check">
                  <input type="checkbox" checked={form.roleIds.includes(r.id)} disabled={missing.length > 0} onChange={() => toggleRole(r.id)} />
                  <span>{r.name} {missing.length > 0 && <span className="muted">— vượt quyền của bạn</span>}</span>
                </label>
              );
            })}
            {errors.roleIds && <p className="error">{errors.roleIds}</p>}
          </>
        )}
        {errors.status && <p className="error">{errors.status}</p>}
        <div className="modal-actions">
          <button className="primary" type="submit" disabled={saving}>{saving ? "Đang lưu…" : "Lưu"}</button>
          <button type="button" onClick={onClose}>Hủy</button>
        </div>
      </form>
    </div>
  );
}

function RoleAssignModal({ user, roles, me, notify, onClose, onSaved }) {
  const initial = user.roles.map((r) => String(r.id));
  const [selected, setSelected] = useState(initial);
  const [saving, setSaving] = useState(false);
  const isSelf = sameId(user.id, me.id);

  const toggle = (id) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  const handleSave = async () => {
    const toAdd = selected.filter((id) => !initial.includes(id));
    const toRemove = initial.filter((id) => !selected.includes(id));
    const ops = [
      ...toAdd.map((id) => ({ id, action: "gán", run: () => api.put(`/users/${user.id}/roles/${id}`) })),
      ...toRemove.map((id) => ({ id, action: "gỡ", run: () => api.delete(`/users/${user.id}/roles/${id}`) })),
    ];
    if (!ops.length) return onClose();

    setSaving(true);
    const results = await Promise.allSettled(ops.map((op) => op.run()));
    setSaving(false);

    const nameOf = (id) => roles.find((x) => sameId(x.id, id))?.name || user.roles.find((x) => sameId(x.id, id))?.name || id;
    const failed = results
      .map((r, i) => ({ r, op: ops[i] }))
      .filter(({ r }) => r.status === "rejected")
      .map(({ r, op }) => `Không thể ${op.action} "${nameOf(op.id)}": ${r.reason.message}`);
    if (failed.length) notify("error", failed.join(" "));
    else notify("success", `Đã cập nhật vai trò cho ${user.fullName}.`);
    onSaved();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Vai trò của {user.fullName}</h3>
          <button type="button" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        {roles.map((r) => {
          const id = String(r.id);
          const missing = missingOf(me, r.permissions);
          const lockedSelf = isSelf && initial.includes(id);
          return (
            <label key={id} className="check">
              <input type="checkbox" checked={selected.includes(id)} disabled={missing.length > 0 || lockedSelf} onChange={() => toggle(id)} />
              <span>
                <b>{r.name}</b> <span className="muted">({r.code}, {r.permissions.length} quyền)</span>
                {missing.length > 0 && <span className="muted"> — vượt quyền của bạn</span>}
                {lockedSelf && <span className="muted"> — không thể tự gỡ</span>}
              </span>
            </label>
          );
        })}
        <div className="modal-actions">
          <button className="primary" onClick={handleSave} disabled={saving}>{saving ? "Đang lưu…" : "Lưu"}</button>
          <button onClick={onClose}>Hủy</button>
        </div>
      </div>
    </div>
  );
}

function RolesPage({ me, notify, reloadMe }) {
  const [roles, setRoles] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [editing, setEditing] = useState(undefined);
  const [loading, setLoading] = useState(false);

  const handleError = useCallback((err) => {
    notify("error", err.message);
    if (err.status === 403) reloadMe().catch(() => {});
  }, [notify, reloadMe]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [r, p] = await Promise.all([
        api.get("/roles", { params: { limit: 100 } }),
        can(me, "permissions:read") ? api.get("/permissions") : Promise.resolve({ data: { data: [] } }),
      ]);
      setRoles(r.data.data);
      setCatalog(p.data.data);
    } catch (err) {
      handleError(err);
    } finally {
      setLoading(false);
    }
  }, [me, handleError]);
  useEffect(() => { load(); }, [load]);

  const deleteRole = async (role) => {
    if (!window.confirm(`Bạn có chắc muốn xóa vai trò "${role.name}"?`)) return;
    try {
      await api.delete(`/roles/${role.id}`);
      notify("success", `Đã xóa vai trò ${role.name}.`);
    } catch (err) { handleError(err); }
    load();
  };

  return (
    <div>
      <div className="toolbar">
        <span className="muted">{roles.length} vai trò</span>
        <span className="spacer" />
        {can(me, "roles:create") && <button className="primary" onClick={() => setEditing(null)}>＋ Thêm vai trò</button>}
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Mã</th><th>Tên (+ mô tả)</th><th>Quyền</th><th>Người dùng</th><th>Loại</th><th>Thao tác</th></tr>
          </thead>
          <tbody>
            {roles.length === 0 ? (
              <tr><td colSpan="6" className="empty">{loading ? "Đang tải…" : "Chưa có vai trò nào"}</td></tr>
            ) : roles.map((r) => (
              <tr key={r.id}>
                <td><code>{r.code}</code></td>
                <td style={{ minWidth: 180 }}><b>{r.name}</b>{r.description && <div className="muted">{r.description}</div>}</td>
                <td style={{ maxWidth: 380 }}>
                  {r.permissions.length === 0 ? <span className="muted">(không có quyền)</span> : r.permissions.map((p) => <span key={p} className="badge perm">{p}</span>)}
                  <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{r.permissions.length} quyền</div>
                </td>
                <td>{r.userCount}</td>
                <td>{r.isSystem ? <span className="badge system">Hệ thống</span> : <span className="badge">Tùy chỉnh</span>}</td>
                <td>
                  <div className="actions">
                    {can(me, "roles:update") && <button className="sm" onClick={() => setEditing(r)}>Sửa</button>}
                    {can(me, "roles:delete") && !r.isSystem && <button className="sm danger" onClick={() => deleteRole(r)}>Xóa</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing !== undefined && (
        <RoleModal role={editing} catalog={catalog} me={me} notify={notify}
          onClose={() => setEditing(undefined)}
          onSaved={() => { setEditing(undefined); load(); reloadMe().catch(() => {}); }} />
      )}
    </div>
  );
}

function RoleModal({ role, catalog, me, notify, onClose, onSaved }) {
  const isNew = !role;
  const [form, setForm] = useState({ code: "", name: role?.name || "", description: role?.description || "" });
  const [perms, setPerms] = useState(role ? [...role.permissions] : []);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const locked = !!role?.isSystem;

  const groups = catalog.reduce((acc, p) => ({ ...acc, [p.resource]: [...(acc[p.resource] || []), p] }), {});
  const togglePerm = (code) => setPerms(perms.includes(code) ? perms.filter((x) => x !== code) : [...perms, code]);

  const validate = () => {
    const e = {};
    if (isNew && !ROLE_CODE_RE.test(form.code.trim())) e.code = "Mã: chữ thường, số, gạch nối; 3–50 ký tự; bắt đầu bằng chữ";
    if (form.name.trim().length < 2) e.name = "Tên vai trò phải có ít nhất 2 ký tự";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async (ev) => {
    ev.preventDefault();
    if (!validate()) return;
    const name = form.name.trim();
    const description = form.description.trim() || null;
    setSaving(true);
    try {
      if (isNew) {
        await api.post("/roles", { code: form.code.trim(), name, description, permissions: perms });
      } else {
        const patch = {};
        if (name !== role.name) patch.name = name;
        if (description !== (role.description ?? null)) patch.description = description;
        if (Object.keys(patch).length) await api.patch(`/roles/${role.id}`, patch);
        const changed = perms.length !== role.permissions.length || perms.some((p) => !role.permissions.includes(p));
        if (!role.isSystem && changed) await api.put(`/roles/${role.id}/permissions`, { permissions: perms });
      }
      notify("success", isNew ? "Tạo vai trò thành công." : "Cập nhật vai trò thành công.");
      onSaved();
    } catch (err) {
      const fe = fieldErrorsOf(err);
      if (err.code === "ROLE_CODE_EXISTS") fe.code = err.message;
      setErrors(fe);
      if (!fe.code && !fe.name && !fe.description) notify("error", err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal-content" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit} noValidate>
        <div className="modal-head">
          <h3>{isNew ? "Thêm vai trò" : `Sửa vai trò: ${role.code}`}</h3>
          <button type="button" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        {isNew && (
          <>
            <label htmlFor="r-code">Mã vai trò *</label>
            <input id="r-code" placeholder="vd: tro-giang" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            {errors.code && <p className="error">{errors.code}</p>}
          </>
        )}
        <label htmlFor="r-name">Tên vai trò *</label>
        <input id="r-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        {errors.name && <p className="error">{errors.name}</p>}
        <label htmlFor="r-desc">Mô tả</label>
        <textarea id="r-desc" rows="2" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        <label>Quyền {locked && <span className="muted">(vai trò hệ thống – không đổi được bộ quyền)</span>}</label>
        {catalog.length === 0 && <p className="muted">Bạn không có quyền xem danh mục quyền (permissions:read).</p>}
        {Object.entries(groups).map(([resource, list]) => (
          <div key={resource} className="group">
            <div className="group-title">{resource}</div>
            {list.map((p) => {
              const notMine = !me.permissions.includes(p.code);
              return (
                <label key={p.code} className="check">
                  <input type="checkbox" checked={perms.includes(p.code)} disabled={locked || notMine} onChange={() => togglePerm(p.code)} />
                  <span><code>{p.code}</code> <span className="muted">— {p.description}{notMine && " (bạn không có quyền này)"}</span></span>
                </label>
              );
            })}
          </div>
        ))}
        {errors.permissions && <p className="error">{errors.permissions}</p>}
        <div className="modal-actions">
          <button className="primary" type="submit" disabled={saving}>{saving ? "Đang lưu…" : "Lưu"}</button>
          <button type="button" onClick={onClose}>Hủy</button>
        </div>
      </form>
    </div>
  );
}

function MyProfile({ me, notify, reloadMe }) {
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "" });
  const [pwErrors, setPwErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const changePassword = async (e) => {
    e.preventDefault();
    const fe = {};
    if (!pw.currentPassword) fe.currentPassword = "Nhập mật khẩu hiện tại";
    if (!PASSWORD_RE.test(pw.newPassword)) fe.newPassword = "Tối thiểu 8 ký tự, có chữ hoa, chữ số và ký tự đặc biệt";
    setPwErrors(fe);
    if (Object.keys(fe).length) return;
    setSaving(true);
    try {
      await api.put("/me/password", pw);
      setPw({ currentPassword: "", newPassword: "" });
      notify("success", "Đã đổi mật khẩu.");
    } catch (err) {
      const f = fieldErrorsOf(err);
      setPwErrors(f);
      if (!Object.keys(f).length) notify("error", err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="card">
        <div className="profile-head">
          <Avatar name={me.fullName} size="lg" />
          <div>
            <h3>{me.fullName}</h3>
            <div className="muted">{me.email}</div>
          </div>
        </div>
        <div className="kv">
          <div className="muted">Số điện thoại</div><div>{me.phone || "—"}</div>
          <div className="muted">Vai trò</div><div>{me.roles.length ? me.roles.map((r) => <span key={r.id} className="badge">{r.name}</span>) : "—"}</div>
          <div className="muted">Đăng nhập gần nhất</div><div>{me.lastLoginAt ? new Date(me.lastLoginAt).toLocaleString("vi-VN") : "—"}</div>
          <div className="muted">Quyền hiệu lực ({me.permissions.length})</div>
          <div>{me.permissions.length ? me.permissions.map((p) => <span key={p} className="badge perm">{p}</span>) : <span className="muted">(không có quyền quản trị)</span>}</div>
        </div>
      </div>
      <form className="card" onSubmit={changePassword} noValidate style={{ maxWidth: 460 }}>
        <h3>Đổi mật khẩu</h3>
        <label htmlFor="cur-pw">Mật khẩu hiện tại</label>
        <input id="cur-pw" type="password" autoComplete="current-password" style={{ width: "100%" }} value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} />
        {pwErrors.currentPassword && <p className="error">{pwErrors.currentPassword}</p>}
        <label htmlFor="new-pw">Mật khẩu mới</label>
        <input id="new-pw" type="password" autoComplete="new-password" style={{ width: "100%" }} value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} />
        {pwErrors.newPassword && <p className="error">{pwErrors.newPassword}</p>}
        <div className="modal-actions">
          <button className="primary" type="submit" disabled={saving}>{saving ? "Đang lưu…" : "Đổi mật khẩu"}</button>
        </div>
      </form>
    </div>
  );
}

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(<App />);
