// Smoke test for the Human Resource Management API.
//
// Checks every endpoint and the main business rules against a RUNNING server
// (start it first with `npm start`, in another terminal). It creates its own test
// accounts and data, so run it against a freshly imported database; to reset
// afterwards, re-import database.sql and run `npm run seed-admin` again.
//
//   npm run smoke-test

const BASE = process.env.API_BASE || "http://localhost:3000/api";
const ADMIN = { username: "admin", password: "Admin@12345" };
const run = Date.now().toString(36); // keeps test usernames unique between runs

let passed = 0;
let failed = 0;
const samples = {};

async function call(method, path, { token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data };
}

function check(label, condition, detail) {
  if (condition) {
    passed++;
    console.log("  PASS  " + label);
  } else {
    failed++;
    console.log("  FAIL  " + label + (detail ? "  ->  " + detail : ""));
  }
}

function expectStatus(label, res, status) {
  check(label, res.status === status, "expected " + status + ", got " + res.status + " " + JSON.stringify(res.data));
}

// Remembers a real response so the documentation can show genuine sample output.
function sample(name, res) {
  samples[name] = { status: res.status, body: res.data };
}

function login(username, password) {
  return call("POST", "/auth?action=login", { body: { username, password } });
}

// Registers a fresh account and logs it in; returns { token, user, username }.
async function newAccount(prefix) {
  const username = prefix + "_" + run;
  const reg = await call("POST", "/auth?action=register", {
    body: { username, email: username + "@test.com", password: "password123" },
  });
  expectStatus("register " + username, reg, 201);
  const res = await login(username, "password123");
  return { token: res.data.token, user: res.data.user, username };
}

// ---- Checks shared by every project: accounts, admin user management, password, logout ----

async function checkAuthBasics(expectedRole) {
  const acct = await newAccount("viewer");
  expectStatus("duplicate username rejected", await call("POST", "/auth?action=register", { body: { username: acct.username, email: "dup" + run + "@test.com", password: "password123" } }), 409);
  expectStatus("duplicate email rejected", await call("POST", "/auth?action=register", { body: { username: "other" + run, email: acct.username + "@test.com", password: "password123" } }), 409);
  expectStatus("short password rejected", await call("POST", "/auth?action=register", { body: { username: "s" + run, email: "s" + run + "@t.com", password: "short" } }), 400);
  expectStatus("bad email rejected", await call("POST", "/auth?action=register", { body: { username: "b" + run, email: "nope", password: "password123" } }), 400);
  expectStatus("missing fields rejected", await call("POST", "/auth?action=register", { body: { username: "m" + run } }), 400);
  expectStatus("wrong password is 401", await login(acct.username, "wrongpass"), 401);
  const lg = await login(acct.username, "password123");
  sample("login", lg);
  check("login returns a token and the user's role (" + expectedRole + ")", lg.status === 200 && typeof lg.data.token === "string" && lg.data.user.role === expectedRole, JSON.stringify(lg.data));
  const prof = await call("GET", "/auth?action=profile", { token: acct.token });
  expectStatus("profile with token", prof, 200);
  sample("profile", prof);
  expectStatus("profile without token is 401", await call("GET", "/auth?action=profile"), 401);
  expectStatus("a made-up token is 401", await call("GET", "/auth?action=profile", { token: "not-a-real-token" }), 401);
  return acct;
}

// users list/detail/suspend/activate — and the admin account staying out of reach
async function checkAdminUsers(adminToken, adminId, acct) {
  const users = await call("GET", "/users", { token: adminToken });
  expectStatus("GET /users", users, 200);
  sample("users_list", users);
  check("admin account is not in the user list", Array.isArray(users.data) && users.data.every((u) => u.role !== "admin"));
  check("list contains the test account", users.data.some((u) => u.username === acct.username));
  expectStatus("non-admin cannot list users (403)", await call("GET", "/users", { token: acct.token }), 403);
  expectStatus("no token cannot list users (401)", await call("GET", "/users"), 401);
  expectStatus("GET /users?id=", await call("GET", "/users?id=" + acct.user.id, { token: adminToken }), 200);
  expectStatus("viewing the admin through /users is 404", await call("GET", "/users?id=" + adminId, { token: adminToken }), 404);
  expectStatus("suspending the admin is 404", await call("PUT", "/users?id=" + adminId + "&action=suspend", { token: adminToken }), 404);
  expectStatus("suspend user", await call("PUT", "/users?id=" + acct.user.id + "&action=suspend", { token: adminToken }), 200);
  expectStatus("suspended user cannot log in (403)", await login(acct.username, "password123"), 403);
  expectStatus("suspended user's existing token is rejected (403)", await call("GET", "/auth?action=profile", { token: acct.token }), 403);
  expectStatus("activate user", await call("PUT", "/users?id=" + acct.user.id + "&action=activate", { token: adminToken }), 200);
  const back = await login(acct.username, "password123");
  expectStatus("activated user can log in again", back, 200);
  acct.token = back.data.token;
  expectStatus("suspending a missing user is 404", await call("PUT", "/users?id=999999&action=suspend", { token: adminToken }), 404);
}

async function checkPasswordAndLogout() {
  const fresh = await newAccount("pw");
  expectStatus("wrong current password is 401", await call("PUT", "/auth?action=change-password", { token: fresh.token, body: { current_password: "nope", new_password: "newpassword1" } }), 401);
  expectStatus("short new password is 400", await call("PUT", "/auth?action=change-password", { token: fresh.token, body: { current_password: "password123", new_password: "short" } }), 400);
  expectStatus("change password", await call("PUT", "/auth?action=change-password", { token: fresh.token, body: { current_password: "password123", new_password: "newpassword1" } }), 200);
  expectStatus("login with the new password", await login(fresh.username, "newpassword1"), 200);
  expectStatus("the old password no longer works", await login(fresh.username, "password123"), 401);
  expectStatus("logout", await call("POST", "/auth?action=logout", { token: fresh.token }), 200);
  expectStatus("the token is dead after logout (401)", await call("GET", "/auth?action=profile", { token: fresh.token }), 401);
}

async function adminLoginToken() {
  const res = await login(ADMIN.username, ADMIN.password);
  expectStatus("admin login", res, 200);
  return { token: res.data.token, id: res.data.user.id };
}

async function main() {
  console.log("Human Resource Management API smoke test\n");
  const admin = await adminLoginToken();
  const at = admin.token;
  const mkEmp = async (prefix, dept, pos) => {
    const username = prefix + "_" + run;
    const res = await call("POST", "/employees", { token: at, body: { username, email: username + "@test.com", password: "password123", department_id: dept, position_id: pos, hire_date: "2026-09-01" } });
    expectStatus("admin creates employee " + username, res, 201);
    const lg = await login(username, "password123");
    return { id: res.data.id, username, token: lg.data.token, user: lg.data.user };
  };

  console.log("Nothing is public (except login)");
  expectStatus("GET /departments without a token is 401", await call("GET", "/departments"), 401);
  expectStatus("GET /positions without a token is 401", await call("GET", "/positions"), 401);
  expectStatus("GET /leave-types without a token is 401", await call("GET", "/leave-types"), 401);
  expectStatus("there is no register action (404)", await call("POST", "/auth?action=register", { body: { username: "x" + run, email: "x@x.com", password: "password123" } }), 404);

  console.log("\nReference data (admin, logged in)");
  const depts = await call("GET", "/departments", { token: at });
  expectStatus("GET /departments", depts, 200);
  sample("departments", depts);
  const poss = await call("GET", "/positions", { token: at });
  expectStatus("GET /positions", poss, 200);
  sample("positions", poss);
  const types = await call("GET", "/leave-types", { token: at });
  expectStatus("GET /leave-types", types, 200);
  sample("leave_types", types);
  const names = types.data.map((t) => t.type_name);
  check("leave types are the fixed five", ["Annual", "Sick", "Unpaid", "Maternity", "Paternity"].every((n) => names.includes(n)), names.join(","));
  const annual = types.data.find((t) => t.type_name === "Annual");
  const sick = types.data.find((t) => t.type_name === "Sick");
  const dep = await call("POST", "/departments", { token: at, body: { department_name: "Smoke Dept " + run } });
  expectStatus("POST /departments", dep, 201);
  expectStatus("duplicate department is 409", await call("POST", "/departments", { token: at, body: { department_name: "Smoke Dept " + run } }), 409);
  expectStatus("department without a name is 400", await call("POST", "/departments", { token: at, body: {} }), 400);
  const pos = await call("POST", "/positions", { token: at, body: { position_title: "Smoke Pos " + run } });
  expectStatus("POST /positions", pos, 201);
  expectStatus("duplicate position is 409", await call("POST", "/positions", { token: at, body: { position_title: "Smoke Pos " + run } }), 409);
  expectStatus("position without a title is 400", await call("POST", "/positions", { token: at, body: {} }), 400);

  console.log("\nAdmin creates employees");
  const empBody = (u, over = {}) => ({ username: u, email: u + "@test.com", password: "password123", department_id: dep.data.id, position_id: pos.data.id, hire_date: "2026-09-01", ...over });
  const e1 = await mkEmp("emp1", dep.data.id, pos.data.id);
  const e2 = await mkEmp("emp2", dep.data.id, pos.data.id);
  expectStatus("an employee cannot create employees (403)", await call("POST", "/employees", { token: e1.token, body: empBody("nope" + run) }), 403);
  expectStatus("no token is 401", await call("POST", "/employees", { body: empBody("nope" + run) }), 401);
  expectStatus("duplicate username is 409", await call("POST", "/employees", { token: at, body: empBody(e1.username, { email: "other" + run + "@test.com" }) }), 409);
  expectStatus("duplicate email is 409", await call("POST", "/employees", { token: at, body: empBody("dupmail" + run, { email: e1.username + "@test.com" }) }), 409);
  expectStatus("short password is 400", await call("POST", "/employees", { token: at, body: empBody("sp" + run, { password: "short" }) }), 400);
  expectStatus("bad email is 400", await call("POST", "/employees", { token: at, body: empBody("be" + run, { email: "nope" }) }), 400);
  expectStatus("bad department is 400", await call("POST", "/employees", { token: at, body: empBody("bd" + run, { department_id: 99999 }) }), 400);
  expectStatus("bad position is 400", await call("POST", "/employees", { token: at, body: empBody("bp" + run, { position_id: 99999 }) }), 400);
  expectStatus("missing hire_date is 400", await call("POST", "/employees", { token: at, body: { ...empBody("mh" + run), hire_date: undefined } }), 400);

  console.log("\nLogin and profile");
  const lg = await login(e1.username, "password123");
  sample("login", lg);
  check("login returns a token and the role 'employee'", lg.status === 200 && typeof lg.data.token === "string" && lg.data.user.role === "employee", JSON.stringify(lg.data));
  expectStatus("login also works with the email address", await login(e1.username + "@test.com", "password123"), 200);
  expectStatus("wrong password is 401", await login(e1.username, "wrongpass"), 401);
  const prof = await call("GET", "/auth?action=profile", { token: e1.token });
  expectStatus("GET profile", prof, 200);
  sample("profile", prof);
  check("profile includes department, position, and a plain-string hire date", prof.data.department_name === "Smoke Dept " + run && prof.data.position_title === "Smoke Pos " + run && prof.data.hire_date === "2026-09-01" && prof.data.status === "active", JSON.stringify(prof.data));
  expectStatus("profile without a token is 401", await call("GET", "/auth?action=profile"), 401);
  expectStatus("a made-up token is 401", await call("GET", "/auth?action=profile", { token: "not-a-real-token" }), 401);
  const aprof = await call("GET", "/auth?action=profile", { token: at });
  check("the admin's profile works too (department Human Resources)", aprof.status === 200 && aprof.data.department_name === "Human Resources" && aprof.data.role === "admin", JSON.stringify(aprof.data));

  console.log("\nAdmin: managing employees");
  const list = await call("GET", "/employees", { token: at });
  expectStatus("GET /employees", list, 200);
  sample("employees_list", list);
  check("the admin account is not in the employee list", list.data.every((e) => e.username !== "admin"));
  check("employees include department_name, position_title, status, hire_date", list.data.some((e) => e.username === e1.username && e.department_name === "Smoke Dept " + run && e.position_title === "Smoke Pos " + run && e.status === "active" && e.hire_date === "2026-09-01"));
  check("no password hash is exposed", !JSON.stringify(list.data).includes("password"));
  expectStatus("an employee cannot list employees (403)", await call("GET", "/employees", { token: e1.token }), 403);
  expectStatus("no token cannot list employees (401)", await call("GET", "/employees"), 401);
  const one = await call("GET", "/employees?id=" + e1.id, { token: at });
  expectStatus("GET /employees?id=", one, 200);
  sample("employee_detail", one);
  check("no password hash in the detail either", !JSON.stringify(one.data).includes("password"));
  expectStatus("viewing the admin as an employee is 404", await call("GET", "/employees?id=" + admin.id, { token: at }), 404);
  expectStatus("a missing employee is 404", await call("GET", "/employees?id=999999", { token: at }), 404);
  const pos2 = await call("POST", "/positions", { token: at, body: { position_title: "Smoke Pos2 " + run } });
  expectStatus("PUT with only a new position", await call("PUT", "/employees?id=" + e1.id, { token: at, body: { position_id: pos2.data.id } }), 200);
  const after = await call("GET", "/employees?id=" + e1.id, { token: at });
  check("position changed; department and status untouched", after.data.position_title === "Smoke Pos2 " + run && after.data.department_name === "Smoke Dept " + run && after.data.status === "active", JSON.stringify(after.data));
  expectStatus("an invalid status is 400", await call("PUT", "/employees?id=" + e1.id, { token: at, body: { status: "fired" } }), 400);
  expectStatus("a bad department is 400", await call("PUT", "/employees?id=" + e1.id, { token: at, body: { department_id: 99999 } }), 400);
  expectStatus("editing the admin through /employees is 404", await call("PUT", "/employees?id=" + admin.id, { token: at, body: { status: "suspended" } }), 404);
  expectStatus("an employee cannot edit employees (403)", await call("PUT", "/employees?id=" + e2.id, { token: e1.token, body: { status: "suspended" } }), 403);
  expectStatus("suspend an employee by setting status", await call("PUT", "/employees?id=" + e2.id, { token: at, body: { status: "suspended" } }), 200);
  expectStatus("a suspended employee cannot log in (403)", await login(e2.username, "password123"), 403);
  expectStatus("their existing token is rejected (403)", await call("GET", "/auth?action=profile", { token: e2.token }), 403);
  expectStatus("reinstate them", await call("PUT", "/employees?id=" + e2.id, { token: at, body: { status: "active" } }), 200);
  const back = await login(e2.username, "password123");
  expectStatus("they can log in again", back, 200);
  e2.token = back.data.token;

  console.log("\nSubmitting leave requests");
  const lr = (type, from, to, reason) => ({ leave_type_id: type, start_date: from, end_date: to, reason });
  expectStatus("submitting without a token is 401", await call("POST", "/leave-requests", { body: lr(annual.leave_type_id, "2030-10-05", "2030-10-09", "x") }), 401);
  expectStatus("missing fields is 400", await call("POST", "/leave-requests", { token: e1.token, body: { leave_type_id: annual.leave_type_id } }), 400);
  expectStatus("end before start is 400", await call("POST", "/leave-requests", { token: e1.token, body: lr(annual.leave_type_id, "2030-10-10", "2030-10-09") }), 400);
  expectStatus("a garbage date is 400", await call("POST", "/leave-requests", { token: e1.token, body: lr(annual.leave_type_id, "soon", "2030-10-09") }), 400);
  expectStatus("an unknown leave type is 400", await call("POST", "/leave-requests", { token: e1.token, body: lr(99999, "2030-10-05", "2030-10-09") }), 400);
  const l1 = await call("POST", "/leave-requests", { token: e1.token, body: lr(annual.leave_type_id, "2030-10-05", "2030-10-09", "Family trip") });
  expectStatus("employee 1 requests annual leave", l1, 201);
  sample("leave_create", l1);
  const l2 = await call("POST", "/leave-requests", { token: e1.token, body: lr(sick.leave_type_id, "2030-11-12", "2030-11-12", "Clinic visit") });
  expectStatus("a one-day request (end == start) is allowed", l2, 201);
  const l3 = await call("POST", "/leave-requests", { token: e2.token, body: lr(sick.leave_type_id, "2030-12-01", "2030-12-03", "Flu") });
  expectStatus("employee 2 requests sick leave", l3, 201);

  console.log("\nListing, filtering, pagination");
  const mine = await call("GET", "/leave-requests", { token: e1.token });
  expectStatus("GET /leave-requests as employee", mine, 200);
  sample("leave_list", mine);
  check("paginated shape {data, page, limit, total}", mine.data && Array.isArray(mine.data.data) && mine.data.page === 1 && mine.data.limit === 10 && typeof mine.data.total === "number");
  check("an employee sees only their own (2)", mine.data.total === 2 && mine.data.data.every((r) => r.employee_username === e1.username));
  const row = mine.data.data.find((r) => r.leave_request_id === l1.data.id);
  check("rows carry type_name, status pending, and plain-string dates", row.type_name === "Annual" && row.status === "pending" && row.start_date === "2030-10-05" && row.end_date === "2030-10-09" && row.reason === "Family trip", JSON.stringify(row));
  const f1 = await call("GET", "/leave-requests?leave_type=Sick", { token: e1.token });
  check("leave_type=Sick (by NAME) narrows to 1", f1.status === 200 && f1.data.total === 1 && f1.data.data[0].leave_request_id === l2.data.id);
  const f2 = await call("GET", "/leave-requests?status=pending&limit=1&page=2", { token: e1.token });
  check("status filter + page 2 of limit 1 returns the 2nd row; total still 2", f2.status === 200 && f2.data.page === 2 && f2.data.limit === 1 && f2.data.data.length === 1 && f2.data.total === 2, JSON.stringify(f2.data));
  const f3 = await call("GET", "/leave-requests?status=approved", { token: e1.token });
  check("status=approved finds nothing yet", f3.status === 200 && f3.data.total === 0);
  const aAll = await call("GET", "/leave-requests?status=pending", { token: at });
  check("admin sees everyone's pending requests", aAll.status === 200 && [l1, l2, l3].every((l) => aAll.data.data.some((r) => r.leave_request_id === l.data.id)));
  const aSick = await call("GET", "/leave-requests?leave_type=Sick&status=pending", { token: at });
  check("admin can combine filters", aSick.status === 200 && aSick.data.data.every((r) => r.type_name === "Sick" && r.status === "pending"));
  const d1 = await call("GET", "/leave-requests?id=" + l1.data.id, { token: e1.token });
  expectStatus("owner views a request", d1, 200);
  sample("leave_detail", d1);
  expectStatus("another employee cannot view it (403)", await call("GET", "/leave-requests?id=" + l1.data.id, { token: e2.token }), 403);
  expectStatus("admin can view it", await call("GET", "/leave-requests?id=" + l1.data.id, { token: at }), 200);
  expectStatus("a missing request is 404", await call("GET", "/leave-requests?id=999999", { token: e1.token }), 404);

  console.log("\nApproving, rejecting, cancelling");
  expectStatus("an employee cannot approve (403)", await call("PUT", "/leave-requests?id=" + l1.data.id + "&action=approve", { token: e1.token }), 403);
  expectStatus("approving a missing request is 404", await call("PUT", "/leave-requests?id=999999&action=approve", { token: at }), 404);
  expectStatus("admin approves", await call("PUT", "/leave-requests?id=" + l1.data.id + "&action=approve", { token: at }), 200);
  expectStatus("approving twice is 400", await call("PUT", "/leave-requests?id=" + l1.data.id + "&action=approve", { token: at }), 400);
  expectStatus("rejecting an approved request is 400", await call("PUT", "/leave-requests?id=" + l1.data.id + "&action=reject", { token: at }), 400);
  check("the status is now 'approved'", (await call("GET", "/leave-requests?id=" + l1.data.id, { token: e1.token })).data.status === "approved");
  expectStatus("the owner cannot cancel an approved request (400)", await call("PUT", "/leave-requests?id=" + l1.data.id + "&action=cancel", { token: e1.token }), 400);
  expectStatus("admin rejects another pending request", await call("PUT", "/leave-requests?id=" + l3.data.id + "&action=reject", { token: at }), 200);
  check("its status is 'rejected'", (await call("GET", "/leave-requests?id=" + l3.data.id, { token: e2.token })).data.status === "rejected");
  expectStatus("a rejected request can't be approved afterwards (400)", await call("PUT", "/leave-requests?id=" + l3.data.id + "&action=approve", { token: at }), 400);

  expectStatus("another employee cannot cancel it (403)", await call("PUT", "/leave-requests?id=" + l2.data.id + "&action=cancel", { token: e2.token }), 403);
  expectStatus("not even the admin can cancel someone else's request (403)", await call("PUT", "/leave-requests?id=" + l2.data.id + "&action=cancel", { token: at }), 403);
  expectStatus("the owner cancels their pending request", await call("PUT", "/leave-requests?id=" + l2.data.id + "&action=cancel", { token: e1.token }), 200);
  expectStatus("a cancelled request no longer exists (404)", await call("GET", "/leave-requests?id=" + l2.data.id, { token: e1.token }), 404);
  check("...and it's gone from the list (1 left)", (await call("GET", "/leave-requests", { token: e1.token })).data.total === 1);
  expectStatus("cancelling it again is 404", await call("PUT", "/leave-requests?id=" + l2.data.id + "&action=cancel", { token: e1.token }), 404);

  console.log("\nPassword change and logout");
  expectStatus("wrong current password is 401", await call("PUT", "/auth?action=change-password", { token: e1.token, body: { current_password: "nope", new_password: "newpassword1" } }), 401);
  expectStatus("short new password is 400", await call("PUT", "/auth?action=change-password", { token: e1.token, body: { current_password: "password123", new_password: "short" } }), 400);
  expectStatus("change password", await call("PUT", "/auth?action=change-password", { token: e1.token, body: { current_password: "password123", new_password: "newpassword1" } }), 200);
  expectStatus("login with the new password", await login(e1.username, "newpassword1"), 200);
  expectStatus("the old password no longer works", await login(e1.username, "password123"), 401);
  expectStatus("logout", await call("POST", "/auth?action=logout", { token: e1.token }), 200);
  expectStatus("the token is dead after logout (401)", await call("GET", "/auth?action=profile", { token: e1.token }), 401);

  console.log("\nStatistics");
  const stats = await call("GET", "/statistics", { token: at });
  expectStatus("GET /statistics", stats, 200);
  sample("statistics", stats);
  check("statistics has the three counts", ["total_employees", "total_departments", "pending_leave_requests"].every((k) => typeof stats.data[k] === "number"), JSON.stringify(stats.data));
  expectStatus("an employee cannot read statistics (403)", await call("GET", "/statistics", { token: e2.token }), 403);
}

main()
  .then(() => {
    console.log("\n" + passed + " passed, " + failed + " failed");
    if (process.env.SAVE_SAMPLES) require("fs").writeFileSync(process.env.SAVE_SAMPLES, JSON.stringify(samples, null, 2));
    process.exit(failed ? 1 : 0);
  })
  .catch((err) => {
    console.error("Test run crashed:", err.message);
    process.exit(1);
  });
