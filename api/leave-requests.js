const db = require("./db");
const { sendJson, getBody, requireAuth, requireAdmin } = require("./helpers");

// GET leave-requests — an employee sees only their own; an admin sees everyone's.
// Both can filter by ?status= and ?leave_type= (the type's name, e.g. Sick), and
// results are paginated (business rule 18), same {data, page, limit, total} shape
// as the paginated lists in the other projects.
async function listLeaveRequests(req, res, query) {
  const user = await requireAuth(req, res);
  if (!user) return;

  let where = "WHERE 1=1";
  const params = [];

  if (user.role !== "admin") {
    where += " AND leave_requests.employee_id = ?";
    params.push(user.user_id);
  }
  if (query.status) {
    where += " AND leave_requests.status = ?";
    params.push(query.status);
  }
  if (query.leave_type) {
    where += " AND leave_types.type_name = ?";
    params.push(query.leave_type);
  }

  let page = parseInt(query.page, 10) || 1;
  let limit = parseInt(query.limit, 10) || 10;
  if (page < 1) page = 1;
  if (limit < 1) limit = 10;
  const offset = (page - 1) * limit;

  const [countRows] = await db.query(
    `SELECT COUNT(*) AS total FROM leave_requests
     JOIN leave_types ON leave_requests.leave_type_id = leave_types.leave_type_id
     ${where}`,
    params
  );
  const total = countRows[0].total;

  const sql = `SELECT leave_requests.*, leave_types.type_name, users.username AS employee_username
               FROM leave_requests
               JOIN leave_types ON leave_requests.leave_type_id = leave_types.leave_type_id
               JOIN users ON leave_requests.employee_id = users.user_id
               ${where}
               ORDER BY leave_requests.created_at DESC
               LIMIT ${limit} OFFSET ${offset}`;
  const [rows] = await db.query(sql, params);

  sendJson(res, 200, { data: rows, page, limit, total });
}

// GET leave-requests?id=1 — an employee may only view their own; an admin may view any.
async function getLeaveRequest(req, res, id) {
  const user = await requireAuth(req, res);
  if (!user) return;

  const [rows] = await db.query(
    `SELECT leave_requests.*, leave_types.type_name, users.username AS employee_username
     FROM leave_requests
     JOIN leave_types ON leave_requests.leave_type_id = leave_types.leave_type_id
     JOIN users ON leave_requests.employee_id = users.user_id
     WHERE leave_requests.leave_request_id = ?`,
    [id]
  );
  const request = rows[0];
  if (!request) {
    return sendJson(res, 404, { error: "Leave request not found" });
  }
  if (user.role !== "admin" && request.employee_id !== user.user_id) {
    return sendJson(res, 403, { error: "You can only view your own leave requests" });
  }
  sendJson(res, 200, request);
}

// POST leave-requests — body: { leave_type_id, start_date, end_date, reason }
async function createLeaveRequest(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return;

  const data = await getBody(req);
  if (!data || !data.leave_type_id || !data.start_date || !data.end_date) {
    return sendJson(res, 400, { error: "leave_type_id, start_date, and end_date are required" });
  }

  const start = new Date(data.start_date);
  const end = new Date(data.end_date);
  if (isNaN(start) || isNaN(end)) {
    return sendJson(res, 400, { error: "start_date and end_date must be valid dates (YYYY-MM-DD)" });
  }
  // "must not be before" — a one-day request (end_date equal to start_date) is fine.
  if (end < start) {
    return sendJson(res, 400, { error: "end_date must not be before start_date" });
  }

  const [typeRows] = await db.query("SELECT leave_type_id FROM leave_types WHERE leave_type_id = ?", [data.leave_type_id]);
  if (typeRows.length === 0) {
    return sendJson(res, 400, { error: "leave_type_id does not reference an existing leave type" });
  }

  const [result] = await db.query(
    `INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, reason, status)
     VALUES (?, ?, ?, ?, ?, 'pending')`,
    [user.user_id, data.leave_type_id, data.start_date, data.end_date, data.reason || null]
  );
  sendJson(res, 201, { id: result.insertId, message: "Leave request submitted" });
}

// PUT leave-requests?id=1&action=cancel — the owner, only while still "pending".
//
// The requirements doc's status column only allows pending / approved / rejected —
// there is no "cancelled" value — so a cancelled request can't be kept around with a
// different status the way cancelled orders or bookings are in the other projects.
// Following the schema as written, cancelling removes the row. (If your course later
// wants cancelled requests kept for history, add 'cancelled' to the status ENUM in
// database.sql and change the DELETE below to an UPDATE.)
async function cancelLeaveRequest(req, res, id) {
  const user = await requireAuth(req, res);
  if (!user) return;

  const [rows] = await db.query(
    "SELECT leave_request_id, employee_id, status FROM leave_requests WHERE leave_request_id = ?",
    [id]
  );
  const request = rows[0];
  if (!request) {
    return sendJson(res, 404, { error: "Leave request not found" });
  }
  if (request.employee_id !== user.user_id) {
    return sendJson(res, 403, { error: "You can only cancel your own leave requests" });
  }
  if (request.status !== "pending") {
    return sendJson(res, 400, { error: "Only a 'pending' leave request can be cancelled" });
  }

  await db.query("DELETE FROM leave_requests WHERE leave_request_id = ?", [id]);
  sendJson(res, 200, { message: "Leave request cancelled" });
}

// PUT leave-requests?id=1&action=approve|reject — admin only, and only from "pending"
// (business rule 10). Shared by both actions since they differ only in the new status.
async function decideLeaveRequest(req, res, id, newStatus) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const [rows] = await db.query("SELECT leave_request_id, status FROM leave_requests WHERE leave_request_id = ?", [id]);
  const request = rows[0];
  if (!request) {
    return sendJson(res, 404, { error: "Leave request not found" });
  }
  if (request.status !== "pending") {
    return sendJson(res, 400, { error: "Only a 'pending' leave request can be approved or rejected" });
  }

  await db.query("UPDATE leave_requests SET status = ? WHERE leave_request_id = ?", [newStatus, id]);
  sendJson(res, 200, { message: "Leave request " + newStatus });
}

// ---- Dispatcher ----
async function handleLeaveRequests(req, res, query) {
  const method = req.method;
  const id = query.id;
  const action = query.action;

  if (method === "GET" && id) {
    await getLeaveRequest(req, res, id);
  } else if (method === "GET") {
    await listLeaveRequests(req, res, query);
  } else if (method === "POST") {
    await createLeaveRequest(req, res);
  } else if (method === "PUT" && id && action === "cancel") {
    await cancelLeaveRequest(req, res, id);
  } else if (method === "PUT" && id && action === "approve") {
    await decideLeaveRequest(req, res, id, "approved");
  } else if (method === "PUT" && id && action === "reject") {
    await decideLeaveRequest(req, res, id, "rejected");
  } else {
    sendJson(res, 400, { error: "Invalid request" });
  }
}

module.exports = { handleLeaveRequests };
