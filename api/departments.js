const db = require("./db");
const { sendJson, getBody, requireAuth, requireAdmin } = require("./helpers");

// Unlike the customer-facing projects, this is an internal HR tool with no
// anonymous audience, so the reference lists require a logged-in user.
async function listDepartments(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return;

  const [rows] = await db.query("SELECT department_id, department_name FROM departments ORDER BY department_name ASC");
  sendJson(res, 200, rows);
}

async function createDepartment(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const data = await getBody(req);
  if (!data || !data.department_name) {
    return sendJson(res, 400, { error: "department_name is required" });
  }

  const [existing] = await db.query("SELECT department_id FROM departments WHERE department_name = ?", [data.department_name]);
  if (existing.length > 0) {
    return sendJson(res, 409, { error: "That department already exists" });
  }

  const [result] = await db.query("INSERT INTO departments (department_name) VALUES (?)", [data.department_name]);
  sendJson(res, 201, { id: result.insertId, message: "Department created" });
}

// ---- Dispatcher ----
async function handleDepartments(req, res) {
  if (req.method === "GET") {
    await listDepartments(req, res);
  } else if (req.method === "POST") {
    await createDepartment(req, res);
  } else {
    sendJson(res, 405, { error: "Method not allowed" });
  }
}

module.exports = { handleDepartments };
