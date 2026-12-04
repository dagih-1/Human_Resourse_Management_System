const bcrypt = require("bcryptjs");
const db = require("./db");
const { sendJson, getBody, requireAdmin } = require("./helpers");

async function departmentExists(departmentId) {
  const [rows] = await db.query("SELECT department_id FROM departments WHERE department_id = ?", [departmentId]);
  return rows.length > 0;
}
async function positionExists(positionId) {
  const [rows] = await db.query("SELECT position_id FROM positions WHERE position_id = ?", [positionId]);
  return rows.length > 0;
}

// The admin account also lives in the users table, but "employees" here means
// role = 'employee' only — the admin never shows up in these lists.
async function listEmployees(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const [rows] = await db.query(
    `SELECT users.user_id, users.username, users.email, users.status, users.hire_date,
            departments.department_name, positions.position_title
     FROM users
     JOIN departments ON users.department_id = departments.department_id
     JOIN positions ON users.position_id = positions.position_id
     WHERE users.role = 'employee'
     ORDER BY users.user_id`
  );
  sendJson(res, 200, rows);
}

async function getEmployee(req, res, id) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const [rows] = await db.query(
    `SELECT users.user_id, users.username, users.email, users.status, users.hire_date,
            users.department_id, users.position_id, users.created_at,
            departments.department_name, positions.position_title
     FROM users
     JOIN departments ON users.department_id = departments.department_id
     JOIN positions ON users.position_id = positions.position_id
     WHERE users.user_id = ? AND users.role = 'employee'`,
    [id]
  );
  if (!rows[0]) {
    return sendJson(res, 404, { error: "Employee not found" });
  }
  sendJson(res, 200, rows[0]);
}

// POST employees — the only way an employee account comes into existence (business rule 6).
async function createEmployee(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const data = await getBody(req);
  if (!data || !data.username || !data.email || !data.password || !data.department_id || !data.position_id || !data.hire_date) {
    return sendJson(res, 400, { error: "username, email, password, department_id, position_id, and hire_date are required" });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
    return sendJson(res, 400, { error: "Invalid email format" });
  }
  if (data.password.length < 8) {
    return sendJson(res, 400, { error: "Password must be at least 8 characters" });
  }
  if (!(await departmentExists(data.department_id))) {
    return sendJson(res, 400, { error: "department_id does not reference an existing department" });
  }
  if (!(await positionExists(data.position_id))) {
    return sendJson(res, 400, { error: "position_id does not reference an existing position" });
  }

  const [existing] = await db.query(
    "SELECT user_id FROM users WHERE username = ? OR email = ?",
    [data.username, data.email]
  );
  if (existing.length > 0) {
    return sendJson(res, 409, { error: "Username or email is already in use" });
  }

  const hash = await bcrypt.hash(data.password, 10);
  const [result] = await db.query(
    `INSERT INTO users (username, email, password_hash, role, department_id, position_id, status, hire_date)
     VALUES (?, ?, ?, 'employee', ?, ?, 'active', ?)`,
    [data.username, data.email, hash, data.department_id, data.position_id, data.hire_date]
  );

  sendJson(res, 201, { id: result.insertId, message: "Employee account created" });
}

// PUT employees?id=1 — FR-A07: "department, position, or status". Any of the three
// may be sent; whichever are left out keep their current value. Setting status to
// 'suspended' is how an employee is locked out (business rule 7) and 'active'
// restores them, so there's no separate suspend/activate endpoint in this project.
async function updateEmployee(req, res, id) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const data = await getBody(req);
  if (!data) {
    return sendJson(res, 400, { error: "Request body is required" });
  }

  const [rows] = await db.query(
    "SELECT user_id, department_id, position_id, status FROM users WHERE user_id = ? AND role = 'employee'",
    [id]
  );
  const employee = rows[0];
  if (!employee) {
    return sendJson(res, 404, { error: "Employee not found" });
  }

  const departmentId = data.department_id !== undefined ? data.department_id : employee.department_id;
  const positionId = data.position_id !== undefined ? data.position_id : employee.position_id;
  const status = data.status !== undefined ? data.status : employee.status;

  if (!(await departmentExists(departmentId))) {
    return sendJson(res, 400, { error: "department_id does not reference an existing department" });
  }
  if (!(await positionExists(positionId))) {
    return sendJson(res, 400, { error: "position_id does not reference an existing position" });
  }
  if (!["active", "suspended"].includes(status)) {
    return sendJson(res, 400, { error: "status must be 'active' or 'suspended'" });
  }

  await db.query(
    "UPDATE users SET department_id = ?, position_id = ?, status = ? WHERE user_id = ?",
    [departmentId, positionId, status, id]
  );
  sendJson(res, 200, { message: "Employee updated" });
}

// ---- Dispatcher ----
async function handleEmployees(req, res, query) {
  const method = req.method;
  const id = query.id;

  if (method === "GET" && id) {
    await getEmployee(req, res, id);
  } else if (method === "GET") {
    await listEmployees(req, res);
  } else if (method === "POST") {
    await createEmployee(req, res);
  } else if (method === "PUT" && id) {
    await updateEmployee(req, res, id);
  } else if (method === "PUT") {
    sendJson(res, 400, { error: "id parameter is required, e.g. ?id=1" });
  } else {
    sendJson(res, 405, { error: "Method not allowed" });
  }
}

module.exports = { handleEmployees };
