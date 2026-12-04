// Vanilla Node.js server — no Express. Built-in http + url modules only.

const http = require("http");
const url = require("url");
const { applyCors } = require("./api/cors");
const { handleAuth } = require("./api/auth");
const { handleEmployees } = require("./api/employees");
const { handleDepartments } = require("./api/departments");
const { handlePositions } = require("./api/positions");
const { handleLeaveTypes } = require("./api/leave-types");
const { handleLeaveRequests } = require("./api/leave-requests");
const { handleStatistics } = require("./api/statistics");

const PORT = 3000;

const server = http.createServer(async (req, res) => {
  if (applyCors(req, res)) return;

  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;
  const query = parsedUrl.query;

  try {
    if (pathname === "/api/auth") {
      await handleAuth(req, res, query);
    } else if (pathname === "/api/employees") {
      await handleEmployees(req, res, query);
    } else if (pathname === "/api/departments") {
      await handleDepartments(req, res);
    } else if (pathname === "/api/positions") {
      await handlePositions(req, res);
    } else if (pathname === "/api/leave-types") {
      await handleLeaveTypes(req, res);
    } else if (pathname === "/api/leave-requests") {
      await handleLeaveRequests(req, res, query);
    } else if (pathname === "/api/statistics") {
      await handleStatistics(req, res);
    } else {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
    }
  } catch (err) {
    console.error(err);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json" });
    }
    res.end(JSON.stringify({ error: "Server error: " + err.message }));
  }
});

server.listen(PORT, () => {
  console.log(`HR Management API running at http://localhost:${PORT}`);
  console.log(`Try logging in: POST http://localhost:${PORT}/api/auth?action=login`);
});
