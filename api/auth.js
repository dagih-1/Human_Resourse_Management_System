const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const db = require("./db");
const { sendJson, getBody, getBearerToken, requireAuth } = require("./helpers");

// There is deliberately no register function in this project: employee accounts
// are created by an administrator through POST /api/employees (business rule 6).

async function login(req, res) {
  const data = await getBody(req);

  if (!data || !data.username || !data.password) {
    return sendJson(res, 400, { error: "username (or email) and password are required" });
  }

  const [rows] = await db.query(
    "SELECT * FROM users WHERE username = ? OR email = ?",
    [data.username, data.username]
  );
  const user = rows[0];

  if (!user || !(await bcrypt.compare(data.password, user.password_hash))) {
    return sendJson(res, 401, { error: "Invalid credentials" });
  }
  if (user.status === "suspended") {
    return sendJson(res, 403, { error: "Account is suspended" });
  }

  const token = crypto.randomBytes(32).toString("hex");
  await db.query(
    `INSERT INTO sessions (user_id, token, created_at, expires_at)
     VALUES (?, ?, NOW(), DATE_ADD(NOW(), INTERVAL 7 DAY))`,
    [user.user_id, token]
  );

  sendJson(res, 200, {
    token,
    user: {
      id: user.user_id,
      username: user.username,
      email: user.email,
      role: user.role,
    },
    message: "Login successful",
  });
}

async function logout(req, res) {
  const token = getBearerToken(req);
  if (token) {
    await db.query("DELETE FROM sessions WHERE token = ?", [token]);
  }
  sendJson(res, 200, { message: "Logged out" });
}

// FR-U03: an employee's profile includes their department, position, and hire date,
// so this joins to those tables rather than returning just the users row.
async function profile(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return;

  const [rows] = await db.query(
    `SELECT users.user_id, users.username, users.email, users.role, users.status, users.hire_date,
            departments.department_name, positions.position_title
     FROM users
     JOIN departments ON users.department_id = departments.department_id
     JOIN positions ON users.position_id = positions.position_id
     WHERE users.user_id = ?`,
    [user.user_id]
  );
  const row = rows[0];

  sendJson(res, 200, {
    id: row.user_id,
    username: row.username,
    email: row.email,
    role: row.role,
    status: row.status,
    hire_date: row.hire_date,
    department_name: row.department_name,
    position_title: row.position_title,
  });
}

async function changePassword(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return;

  const data = await getBody(req);
  if (!data || !data.current_password || !data.new_password) {
    return sendJson(res, 400, { error: "current_password and new_password are required" });
  }
  if (!(await bcrypt.compare(data.current_password, user.password_hash))) {
    return sendJson(res, 401, { error: "Current password is incorrect" });
  }
  if (data.new_password.length < 8) {
    return sendJson(res, 400, { error: "New password must be at least 8 characters" });
  }

  const hash = await bcrypt.hash(data.new_password, 10);
  await db.query("UPDATE users SET password_hash = ? WHERE user_id = ?", [hash, user.user_id]);

  sendJson(res, 200, { message: "Password updated" });
}

// ---- Dispatcher: routes by ?action= plus HTTP method ----
async function handleAuth(req, res, query) {
  const action = query.action || "";
  const method = req.method;

  if (action === "login" && method === "POST") {
    await login(req, res);
  } else if (action === "logout" && method === "POST") {
    await logout(req, res);
  } else if (action === "profile" && method === "GET") {
    await profile(req, res);
  } else if (action === "change-password" && method === "PUT") {
    await changePassword(req, res);
  } else {
    sendJson(res, 404, { error: "Unknown action. Use ?action=login|logout|profile|change-password" });
  }
}

module.exports = { handleAuth };
