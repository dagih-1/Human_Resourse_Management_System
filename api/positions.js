const db = require("./db");
const { sendJson, getBody, requireAuth, requireAdmin } = require("./helpers");

async function listPositions(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return;

  const [rows] = await db.query("SELECT position_id, position_title FROM positions ORDER BY position_title ASC");
  sendJson(res, 200, rows);
}

async function createPosition(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const data = await getBody(req);
  if (!data || !data.position_title) {
    return sendJson(res, 400, { error: "position_title is required" });
  }

  const [existing] = await db.query("SELECT position_id FROM positions WHERE position_title = ?", [data.position_title]);
  if (existing.length > 0) {
    return sendJson(res, 409, { error: "That position already exists" });
  }

  const [result] = await db.query("INSERT INTO positions (position_title) VALUES (?)", [data.position_title]);
  sendJson(res, 201, { id: result.insertId, message: "Position created" });
}

// ---- Dispatcher ----
async function handlePositions(req, res) {
  if (req.method === "GET") {
    await listPositions(req, res);
  } else if (req.method === "POST") {
    await createPosition(req, res);
  } else {
    sendJson(res, 405, { error: "Method not allowed" });
  }
}

module.exports = { handlePositions };
