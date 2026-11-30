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

- `GET /api/v1/students` and `POST /api/v1/students` read/write student records.
- `GET /api/v1/subjects` lists the subject catalog.
- `GET /api/v1/attendance?subject_code=CS501&session_date=YYYY-MM-DD` reads a session.
- `POST /api/v1/attendance` saves manual attendance.
- `GET /api/v1/attendance/template` downloads a workbook populated with database USNs.
- `POST /api/v1/attendance/import` validates an `.xlsx` file by USN and writes to the same attendance table.

Attendance is unique by student, subject, and session date. Duplicate submissions return HTTP 409 and do not modify existing rows. Workbook columns include `USN` and `Attendance Status` (`Present` or `Absent`).

The dashboard still uses demo records for analytics, marks, risk, notifications, and most student cards. Login, JWT, and role-based authorization are not implemented yet; keep this project local and use only synthetic data until that phase is complete.
