# Group Members
1,Dagmawit Hagos            RCD/0596/2017
2,Yafet solomon              RCD/1817/2017
3,Elshaday Abebayehu         RCD/   /2017
4,Sofanit Ashebir           RCD/   /2017
5,Saron Abnet               RCD/   /2017





# Human Resource Management System — API (vanilla Node.js, no Express)

Plain Node.js (no framework) REST-style API using the built-in `http` module
and `mysql2`. Built the same way as the other Node.js APIs in this course —
no PHP anywhere in this project.

## Setup

1. **Install Node.js** (v18 or newer) from https://nodejs.org if you don't have it.
2. **Start MySQL only** from the XAMPP Control Panel.
3. **Import the database:** phpMyAdmin → Import → `database.sql` → Go. Creates `hr_db`, all 6 tables, and seeds departments, positions, and the fixed leave types.
4. **Install dependencies:** `npm install`
5. **Create the admin account:** `npm run seed-admin` (prints `admin` / `Admin@12345`). This uses the `Human Resources` department and `HR Administrator` position seeded by `database.sql`, since every account here needs a department, position, and hire date — don't rename or delete those two rows.
6. **Start the server:** `npm start`
7. **Test it:** log in with `POST http://localhost:3000/api/auth?action=login` (this project has no public list endpoint — everything needs a login).

## Authentication — and the biggest difference from the other projects

Bearer token, same pattern as every other project. **But there is no register endpoint.** Employee accounts are created only by an administrator through `POST /api/employees` (business rule 6), so a front end for this project has a login page and no sign-up page.

## Endpoints

### Authentication & Account — `/api/auth`
| Method | URL | Purpose |
|---|---|---|
| POST | `auth?action=login` | Authenticate employee/admin, returns a token |
| POST | `auth?action=logout` | Log out |
| GET | `auth?action=profile` | Your profile, including department, position, and hire date |
| PUT | `auth?action=change-password` | Change password |

### Employees — Admin — `/api/employees`
| Method | URL | Purpose |
|---|---|---|
| GET | `employees` | List employees — admin only |
| GET | `employees?id=1` | View employee details — admin only |
| POST | `employees` | Create an employee account — admin only |
| PUT | `employees?id=1` | Edit department, position, and/or status — admin only |

- **Creating** takes `{ username, email, password, department_id, position_id, hire_date }`. `hire_date` (YYYY-MM-DD) is required because the schema makes it `NOT NULL`, even though the doc's validation table doesn't list it among the required fields.
- **Editing** takes any of `{ department_id, position_id, status }` — send only what you're changing; the rest keep their current values. `status` is `active` or `suspended`, and this is how an employee is suspended or reinstated (business rule 7). **There is no separate suspend/activate endpoint here**, unlike most other projects — FR-A07 already covers it, so there's no gap to close.
- These endpoints only ever see accounts with role `employee`. The admin's own account never appears in the list, and can't be edited or suspended through this API.

### Departments — `/api/departments`, Positions — `/api/positions`
| Method | URL | Purpose |
|---|---|---|
| GET | `departments` / `positions` | List them |
| POST | `departments` / `positions` | Add one — admin only |

No edit/delete, matching the requirements doc.

### Leave Types — `/api/leave-types`
| Method | URL | Purpose |
|---|---|---|
| GET | `leave-types` | List leave types (Annual, Sick, Unpaid, Maternity, Paternity) |

Fixed reference data seeded by `database.sql` (business rule 14) — there is no endpoint to add, edit, or delete them.

**Interpretation worth knowing:** in the customer-facing projects the reference lists (genres, categories, etc.) are public. Here, the three lists above require a logged-in user, since this is an internal HR tool with no anonymous audience and the requirements doc frames these as employee operations. Every user this system has is logged in, so this costs a front end nothing.

### Leave Requests — `/api/leave-requests`
| Method | URL | Purpose |
|---|---|---|
| GET | `leave-requests` | Your own requests if you're an employee; everyone's if you're an admin. Paginated and filterable. |
| GET | `leave-requests?id=1` | One request's details — yours, or any if you're an admin |
| POST | `leave-requests` | Body: `{ leave_type_id, start_date, end_date, reason }` |
| PUT | `leave-requests?id=1&action=cancel` | Cancel your own request — only while `pending` |
| PUT | `leave-requests?id=1&action=approve` | Admin only — `pending` → `approved` |
| PUT | `leave-requests?id=1&action=reject` | Admin only — `pending` → `rejected` |

List query parameters: `status` (`pending`/`approved`/`rejected`), `leave_type` (the type's **name**, e.g. `Sick`), `page`, `limit` (default 10). Response shape is `{ data, page, limit, total }`, the same as the other paginated lists.

`end_date` may equal `start_date` (a one-day request) but may not be before it. Only a `pending` request can be approved or rejected — anything already decided is rejected with 400, so an approved request can't be flipped to rejected later (business rule 10).

**Cancelling deletes the request — read this one before building a "My requests" screen.** The requirements doc's `status` column only allows `pending`, `approved`, and `rejected` — there is no `cancelled` value. In the other projects a cancelled booking or order is kept with a `cancelled` status; here that isn't possible without changing the schema, so `PUT ...&action=cancel` removes the row entirely. The endpoint still uses PUT (as the doc specifies), but a cancelled request will simply vanish from later listings. If your course would rather keep cancelled requests for history, add `'cancelled'` to the status `ENUM` in `database.sql` and change the `DELETE` in `cancelLeaveRequest()` (in `api/leave-requests.js`) to an `UPDATE` — that's the only code change needed.

Cancelling is owner-only: an administrator can't cancel someone else's request (business rule 8). Any logged-in account, including the admin's, can submit a leave request — the API doesn't distinguish.

### Statistics — Admin — `/api/statistics`
| Method | URL | Purpose |
|---|---|---|
| GET | `statistics` | Returns `{ total_employees, total_departments, pending_leave_requests }`. |

## Trying the API

- **`requests.http`** — ready-made requests for the VS Code **REST Client** extension. Install the extension, open the file, and click **Send Request** above any request. Run the login request(s) near the top first: every later request reuses their tokens automatically. Requests marked `expect: 4xx` are examples that are *supposed* to be refused (they show what a 401, 403, 404, or 409 looks like).
- **`npm run smoke-test`** — an instructor check. With the server running, it exercises every endpoint and the main business rules and prints PASS or FAIL for each. It creates its own test data, so run it against a freshly imported database; to reset afterwards, re-import `database.sql` and run `npm run seed-admin` again.

### Data formats

- Prices, totals, and counts are JSON **numbers** (`240`, `15.99`), never strings.
- Dates are plain `"YYYY-MM-DD"` strings and date-times are `"YYYY-MM-DD HH:MM:SS"` strings, exactly as stored — no timezone conversion, so a date never shifts by a day. Times are `"HH:MM:SS"`.
- Every error is `{ "error": "message" }` with an appropriate status code (400 invalid input, 401 not logged in, 403 not allowed, 404 not found, 409 conflict).

## Validation implemented

| Area | Validation |
|---|---|
| Employee creation | Required username, email, password, department_id, position_id, hire_date; unique username and email; valid email format; password ≥ 8 characters; department_id and position_id must reference existing rows; password is stored hashed |
| Login | Required credentials; rejects invalid credentials; rejects suspended accounts |
| Leave request | Authenticated; leave_type_id must reference an existing leave type; valid dates; end_date not before start_date |
| Leave status change | Admin only; only from `pending` to `approved` or `rejected` |
| Administration | Every admin endpoint checks authentication, account status, and admin role before proceeding |

## Project structure
```
hr-api-node/
├── package.json
├── server.js
├── seed_admin.js
├── database.sql
├── README.md
└── api/
    ├── db.js
    ├── cors.js
    ├── helpers.js
    ├── auth.js
    ├── employees.js
    ├── departments.js
    ├── positions.js
    ├── leave-types.js
    ├── leave-requests.js
    └── statistics.js
```
