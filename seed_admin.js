// Run this once from your terminal after importing database.sql:
//   npm run seed-admin
//
// Unlike the other projects, the admin's row needs a department, position, and hire
// date too (they're NOT NULL on the users table), so this uses the 'Human Resources'
// department and 'HR Administrator' position that database.sql seeds.

const bcrypt = require("bcryptjs");
const db = require("./api/db");

async function seedAdmin() {
  const username = "admin";
  const email = "admin@example.com";
  const password = "Admin@12345";

  const [existing] = await db.query("SELECT user_id FROM users WHERE username = ?", [username]);
  if (existing.length > 0) {
    console.log(`Admin account already exists. Username: ${username}`);
    process.exit(0);
  }

  const [deptRows] = await db.query("SELECT department_id FROM departments WHERE department_name = 'Human Resources'");
  const [posRows] = await db.query("SELECT position_id FROM positions WHERE position_title = 'HR Administrator'");
  if (!deptRows[0] || !posRows[0]) {
    console.error("Could not find the 'Human Resources' department or 'HR Administrator' position — did database.sql import correctly?");
    process.exit(1);
  }

  const hash = await bcrypt.hash(password, 10);
  await db.query(
    `INSERT INTO users (username, email, password_hash, role, department_id, position_id, status, hire_date)
     VALUES (?, ?, ?, 'admin', ?, ?, 'active', CURDATE())`,
    [username, email, hash, deptRows[0].department_id, posRows[0].position_id]
  );

  console.log("Admin account created.");
  console.log(`Username: ${username}`);
  console.log(`Password: ${password}`);
  console.log("(Change this password after first login.)");
  process.exit(0);
}

seedAdmin().catch((err) => {
  console.error("Failed to seed admin:", err.message);
  process.exit(1);
});
