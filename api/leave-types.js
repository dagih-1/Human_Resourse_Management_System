const db = require("./db");
const { sendJson, requireAuth } = require("./helpers");

// Leave types are fixed reference data seeded by database.sql (business rule 14) —
// read-only by design, with no endpoint to add, edit, or delete them.
async function listLeaveTypes(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return;

  const [rows] = await db.query("SELECT leave_type_id, type_name FROM leave_types ORDER BY type_name ASC");
  sendJson(res, 200, rows);
}

// ---- Dispatcher ----
async function handleLeaveTypes(req, res) {
  if (req.method === "GET") {
    await listLeaveTypes(req, res);
  } else {
    sendJson(res, 405, { error: "Method not allowed" });
  }
}

module.exports = { handleLeaveTypes };
