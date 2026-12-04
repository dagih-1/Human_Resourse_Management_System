const db = require("./db");
const { sendJson, requireAdmin } = require("./helpers");

async function getStatistics(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const [[{ total: totalEmployees }]] = await db.query("SELECT COUNT(*) AS total FROM users WHERE role = 'employee'");
  const [[{ total: totalDepartments }]] = await db.query("SELECT COUNT(*) AS total FROM departments");
  const [[{ total: pendingLeaveRequests }]] = await db.query(
    "SELECT COUNT(*) AS total FROM leave_requests WHERE status = 'pending'"
  );

  sendJson(res, 200, {
    total_employees: totalEmployees,
    total_departments: totalDepartments,
    pending_leave_requests: pendingLeaveRequests,
  });
}

// ---- Dispatcher ----
async function handleStatistics(req, res) {
  if (req.method === "GET") {
    await getStatistics(req, res);
  } else {
    sendJson(res, 405, { error: "Method not allowed" });
  }
}

module.exports = { handleStatistics };
