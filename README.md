# AI Student Performance System

FastAPI and PostgreSQL backend with the supplied Next.js dashboard in `frontend/`. Attendance manual entry and `.xlsx` import use the same PostgreSQL `attendance` table. Other dashboard charts and pages still contain the frontend's original demo data.

## Requirements

- Python 3.11+
- PostgreSQL 16 (Docker Compose is provided)
- Node.js and pnpm

## Start PostgreSQL and create the database

PostgreSQL 19 and pgAdmin 4 are installed on the development computer. Start the `postgresql-x64-19` Windows service, open pgAdmin, connect to the local server, and create a database named `student_performance_db`. If you use the optional Docker database instead, run `docker compose up -d db` (do not run both servers on port 5432).

Copy `.env.example` to `.env` and set `DATABASE_URL` to the local server credentials. The Docker Compose default is `postgresql+psycopg://postgres:postgres@localhost:5432/student_performance_db`.

Install and run the backend:

```powershell
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
alembic upgrade head
python scripts/seed_demo_data.py
uvicorn app.main:app --reload
```

The seed command adds 58 synthetic students and five synthetic subjects from the supplied UI fixture, so the attendance form has matching USNs and subject codes. It is idempotent. These are fictional demo records; replace them with authorized college records before operational use.

## Start the frontend

In a second terminal:

```powershell
cd frontend
Copy-Item .env.local.example .env.local
pnpm install
pnpm dev
```

Open `http://localhost:3000`. The API docs are at `http://localhost:8000/docs`; `/health` checks both the API process and database connection.

To run the API checks, install `requirements-dev.txt` and run `python -m pytest -q` from the project root.

## Configuration

| Variable | Purpose | Default |
|---|---|---|
| `APP_NAME` | API title | `AI Student Performance System API` |
| `APP_ENV` | Environment label | `development` |
| `DEBUG` | Debug setting | `false` |
| `DATABASE_URL` | SQLAlchemy PostgreSQL URL | `postgresql+psycopg://postgres:postgres@localhost:5432/student_performance_db` |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins | `http://localhost:3000` |
| `NEXT_PUBLIC_API_URL` | Backend base URL for browser requests | `http://localhost:8000` |

Never commit `.env` or real student data. `.env.example` and `frontend/.env.local.example` are safe templates.

## Current API integration

- **Auth & RBAC**: `POST /api/v1/auth/register` (initial bootstrap), `POST /api/v1/auth/login` (OAuth2 password flow returning JWT), `POST /api/v1/auth/register-user` (HOD only), `GET /api/v1/auth/users` (HOD only), `GET /api/v1/auth/me`, `GET/PUT /api/v1/settings/advisor-access`.
- **Students & Subjects**: `GET /api/v1/students` (with `?search=`), `GET /api/v1/students/{usn}`, `POST /api/v1/students`, `PATCH /api/v1/students/{usn}`, `DELETE /api/v1/students/{usn}` (soft delete, HOD only), `GET /api/v1/students/template`, `POST /api/v1/students/import` (`.xlsx` bulk upload), `GET /api/v1/subjects`, `POST /api/v1/subjects` (HOD only).
- **Attendance**: `GET /api/v1/attendance?subject_code=CS501&session_date=YYYY-MM-DD`, `POST /api/v1/attendance`, `GET /api/v1/attendance/template`, `POST /api/v1/attendance/import` (`.xlsx` upload).
- **Internal Marks & CGPA**: `POST /api/v1/marks` (upserts assessment scores with bounds validation), `GET /api/v1/marks`, `GET /api/v1/marks/template`, `POST /api/v1/marks/import` (`.xlsx` bulk upsert), `GET /api/v1/students/{usn}/profile` (includes VTU-scale CGPA estimate).
- **Analytics, ML Risk & Dashboards**: `GET /api/v1/analytics/attendance`, `GET /api/v1/analytics/attendance/student`, `GET /api/v1/analytics/marks`, `GET /api/v1/analytics/risk` (`scikit-learn` `ml_logreg_v1` classifier), `POST /api/v1/analytics/risk/recompute` (persists snapshots into `academic_risk_results`), `GET /api/v1/dashboard/hod`, `GET /api/v1/dashboard/overview` (includes live trends & recent activity), `GET /api/v1/dashboard/student`.
- **Reports & Notifications**: `GET /api/v1/reports/export/excel`, `GET /api/v1/reports/export/pdf`, `GET /api/v1/notifications`, `POST /api/v1/notifications/read-all`, `POST /api/v1/notifications/{id}/read` (with automatic low-attendance and high-risk alert generation).

Attendance is unique by student, subject, and session date. Duplicate submissions return HTTP 409 and do not modify existing rows. Workbook columns include `USN` and `Attendance Status` (`Present` or `Absent`).

`scripts/seed_demo_data.py` also seeds four clearly labeled synthetic demo accounts (password `DemoPass123!`) for local testing: `hod@edutrack.demo.invalid`, `advisor@edutrack.demo.invalid`, `teacher@edutrack.demo.invalid`, and `ananya.rao@student.edu`. Replace all demo accounts and set a strong `JWT_SECRET_KEY` before any operational use.

## Team / Contributors

- `prathamdevadiga-boop`
- `dinesharjun961-stack`
- `Yuganth-Shetty`
- `Gurudev02`
