from io import BytesIO

from openpyxl import Workbook, load_workbook
from sqlalchemy import select

from app.core.security import create_access_token
from app.models.academic import Notification, Student, User


def _register_hod_and_login(client, email="hod@college.edu", password="password123"):
    reg = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password, "role": "hod"},
    )
    assert reg.status_code == 201
    token_resp = client.post(
        "/api/v1/auth/login",
        data={"username": email, "password": password},
    )
    assert token_resp.status_code == 200
    return token_resp.json()["access_token"]


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_auth_bootstrap_login_and_rbac(client):
    hod_token = _register_hod_and_login(client)

    # Second open /register must be blocked once a user exists
    blocked = client.post(
        "/api/v1/auth/register",
        json={"email": "other@college.edu", "password": "password123", "role": "hod"},
    )
    assert blocked.status_code == 403

    # /auth/me returns current user
    me = client.get("/api/v1/auth/me", headers=_auth_headers(hod_token))
    assert me.status_code == 200
    assert me.json()["role"] == "hod"

    # HOD can create a teacher account via /register-user
    created_teacher = client.post(
        "/api/v1/auth/register-user",
        json={"email": "teacher@college.edu", "password": "password123", "role": "teacher"},
        headers=_auth_headers(hod_token),
    )
    assert created_teacher.status_code == 201
    assert created_teacher.json()["role"] == "teacher"

    teacher_token = client.post(
        "/api/v1/auth/login",
        data={"username": "teacher@college.edu", "password": "password123"},
    ).json()["access_token"]

    # Non-HOD cannot call /register-user
    forbidden = client.post(
        "/api/v1/auth/register-user",
        json={"email": "another@college.edu", "password": "password123", "role": "student"},
        headers=_auth_headers(teacher_token),
    )
    assert forbidden.status_code == 403

    # Invalid JWT sub fails cleanly with 401
    bad_token = create_access_token({"sub": "not-an-int", "role": "hod"})
    unauth = client.get("/api/v1/auth/me", headers=_auth_headers(bad_token))
    assert unauth.status_code == 401


def test_student_and_subject_crud_with_roles(client):
    hod_token = _register_hod_and_login(client)
    client.post(
        "/api/v1/auth/register-user",
        json={"email": "teacher@college.edu", "password": "password123", "role": "teacher"},
        headers=_auth_headers(hod_token),
    )
    teacher_token = client.post(
        "/api/v1/auth/login",
        data={"username": "teacher@college.edu", "password": "password123"},
    ).json()["access_token"]

    # Teacher can create & update student
    created = client.post(
        "/api/v1/students",
        json={
            "usn": "4ad23cs002",
            "full_name": "Ananya Rao",
            "email": "ananya@college.edu",
            "semester": 5,
        },
        headers=_auth_headers(teacher_token),
    )
    assert created.status_code == 201
    assert created.json()["usn"] == "4AD23CS002"

    # Search finds Ananya
    listed = client.get("/api/v1/students", params={"search": "Ananya"})
    assert listed.status_code == 200
    assert [s["usn"] for s in listed.json()] == ["4AD23CS002"]

    # Patch updates name
    updated = client.patch(
        "/api/v1/students/4AD23CS002",
        json={"full_name": "Ananya R."},
        headers=_auth_headers(teacher_token),
    )
    assert updated.status_code == 200
    assert updated.json()["full_name"] == "Ananya R."

    # Teacher cannot delete student or create subject (HOD only)
    assert client.delete("/api/v1/students/4AD23CS002", headers=_auth_headers(teacher_token)).status_code == 403
    assert client.post(
        "/api/v1/subjects",
        json={"code": "CS502", "name": "Cloud Computing", "semester": 5},
        headers=_auth_headers(teacher_token),
    ).status_code == 403

    # HOD can create subject & soft-delete student
    subj = client.post(
        "/api/v1/subjects",
        json={"code": "cs502", "name": "Cloud Computing", "semester": 5},
        headers=_auth_headers(hod_token),
    )
    assert subj.status_code == 201
    assert subj.json()["code"] == "CS502"

    deleted = client.delete("/api/v1/students/4AD23CS002", headers=_auth_headers(hod_token))
    assert deleted.status_code == 204
    assert client.get("/api/v1/students/4AD23CS002").status_code == 404


def test_marks_analytics_risk_dashboards_and_notifications(client):
    hod_token = _register_hod_and_login(client)

    # Seed attendance for 4AD23CS001 (1 present, 1 absent => 50% attendance)
    for d, present in [("2026-11-20", True), ("2026-11-21", False)]:
        resp = client.post(
            "/api/v1/attendance",
            json={"subject_code": "CS501", "session_date": d, "records": [{"usn": "4AD23CS001", "present": present}]},
        )
        assert resp.status_code == 201

    # Validation rejects marks_obtained > max_marks cleanly with 422
    invalid_mark = client.post(
        "/api/v1/marks",
        json={
            "usn": "4AD23CS001",
            "subject_code": "CS501",
            "assessment_name": "IA 1",
            "marks_obtained": 35,
            "max_marks": 30,
        },
        headers=_auth_headers(hod_token),
    )
    assert invalid_mark.status_code == 422

    # Create and upsert mark
    created_mark = client.post(
        "/api/v1/marks",
        json={
            "usn": "4AD23CS001",
            "subject_code": "CS501",
            "assessment_name": "IA 1",
            "marks_obtained": 12,
            "max_marks": 30,
        },
        headers=_auth_headers(hod_token),
    )
    assert created_mark.status_code == 201
    assert created_mark.json()["usn"] == "4AD23CS001"
    assert created_mark.json()["subject_code"] == "CS501"

    upserted_mark = client.post(
        "/api/v1/marks",
        json={
            "usn": "4AD23CS001",
            "subject_code": "CS501",
            "assessment_name": "IA 1",
            "marks_obtained": 15,
            "max_marks": 30,
        },
        headers=_auth_headers(hod_token),
    )
    assert upserted_mark.status_code == 201
    assert float(upserted_mark.json()["marks_obtained"]) == 15.0

    marks_list = client.get("/api/v1/marks", params={"usn": "4AD23CS001"}, headers=_auth_headers(hod_token))
    assert marks_list.status_code == 200
    assert len(marks_list.json()) == 1

    # Attendance analytics flags 4AD23CS001 (50% < 85%)
    att_summary = client.get("/api/v1/analytics/attendance", headers=_auth_headers(hod_token))
    assert att_summary.status_code == 200
    assert att_summary.json()["alert_count"] == 1
    assert att_summary.json()["records"][0]["attendance_pct"] == 50.0

    # Marks analytics
    marks_summary = client.get("/api/v1/analytics/marks", headers=_auth_headers(hod_token))
    assert marks_summary.status_code == 200
    assert marks_summary.json()[0]["average_pct"] == 50.0

    # Risk analysis classifies 4AD23CS001 (50% att, 50% marks => Medium Risk)
    risk = client.get("/api/v1/analytics/risk", headers=_auth_headers(hod_token))
    assert risk.status_code == 200
    assert risk.json()["distribution"]["Medium Risk"] == 1

    # HOD dashboard & Overview
    hod_dash = client.get("/api/v1/dashboard/hod", headers=_auth_headers(hod_token))
    assert hod_dash.status_code == 200
    assert hod_dash.json()["total_students"] == 1
    assert hod_dash.json()["attendance_alerts"] == 1
    assert hod_dash.json()["average_attendance_pct"] == 50.0
    assert hod_dash.json()["average_marks_pct"] == 50.0

    overview = client.get("/api/v1/dashboard/overview", headers=_auth_headers(hod_token))
    assert overview.status_code == 200
    assert overview.json()["total_subjects"] == 1

    # Student profile
    profile = client.get("/api/v1/students/4AD23CS001/profile", headers=_auth_headers(hod_token))
    assert profile.status_code == 200
    assert profile.json()["cgpa_estimate"]["cgpa"] == 5.0
    assert profile.json()["risk"]["risk_level"] == "Medium Risk"


def test_student_isolation_and_notifications(client):
    hod_token = _register_hod_and_login(client)
    # Create student user and link to 4AD23CS001
    stu_user = client.post(
        "/api/v1/auth/register-user",
        json={"email": "student@example.edu", "password": "password123", "role": "student"},
        headers=_auth_headers(hod_token),
    )
    assert stu_user.status_code == 201
    stu_user_id = stu_user.json()["id"]

    # Create another student 4AD23CS002
    client.post(
        "/api/v1/students",
        json={"usn": "4AD23CS002", "full_name": "Other Student", "email": "other@example.edu", "semester": 5},
        headers=_auth_headers(hod_token),
    )

    # Link stu_user_id to 4AD23CS001 and add a notification via overridden DB session
    from app.db.session import get_db
    import app.main as main_module

    db = next(main_module.app.dependency_overrides[get_db]())
    try:
        s1 = db.scalar(select(Student).where(Student.usn == "4AD23CS001"))
        s1.user_id = stu_user_id
        notif = Notification(user_id=stu_user_id, title="Welcome", body="Account ready")
        db.add(notif)
        db.commit()
    finally:
        db.close()

    stu_token = client.post(
        "/api/v1/auth/login",
        data={"username": "student@example.edu", "password": "password123"},
    ).json()["access_token"]

    # Student can access their own dashboard & profile
    own_dash = client.get("/api/v1/dashboard/student", headers=_auth_headers(stu_token))
    assert own_dash.status_code == 200
    assert own_dash.json()["student"]["usn"] == "4AD23CS001"

    # Student cannot access another student's profile, attendance, or marks
    assert client.get("/api/v1/students/4AD23CS002/profile", headers=_auth_headers(stu_token)).status_code == 403
    assert client.get("/api/v1/analytics/attendance/student", params={"usn": "4AD23CS002"}, headers=_auth_headers(stu_token)).status_code == 403
    assert client.get("/api/v1/marks", params={"usn": "4AD23CS002"}, headers=_auth_headers(stu_token)).status_code == 403
    assert client.get("/api/v1/dashboard/hod", headers=_auth_headers(stu_token)).status_code == 403

    # Notifications list and mark read
    notifs = client.get("/api/v1/notifications", headers=_auth_headers(stu_token))
    assert notifs.status_code == 200
    assert len(notifs.json()) == 1
    assert notifs.json()[0]["read"] is False

    read_all = client.post("/api/v1/notifications/read-all", headers=_auth_headers(stu_token))
    assert read_all.status_code == 200
    assert read_all.json()["updated"] == 1
    assert client.get("/api/v1/notifications", headers=_auth_headers(stu_token)).json()[0]["read"] is True


def test_students_and_marks_excel_import(client):
    hod_token = _register_hod_and_login(client)
    xlsx_mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

    # 1. Students template downloads cleanly
    s_tpl = client.get("/api/v1/students/template")
    assert s_tpl.status_code == 200
    s_rows = list(load_workbook(BytesIO(s_tpl.content)).active.values)
    assert s_rows[0] == ("USN", "Full Name", "Email", "Semester")

    # 2. Import new student + skip existing 4AD23CS001
    wb_students = Workbook()
    ws_students = wb_students.active
    ws_students.append(["USN", "Full Name", "Email", "Semester"])
    ws_students.append(["4AD23CS001", "Demo Student", "student@example.edu", 5])
    ws_students.append(["4AD23CS099", "Kavya Rao", "kavya@example.edu", 5])
    buf_s = BytesIO()
    wb_students.save(buf_s)

    s_imp = client.post(
        "/api/v1/students/import",
        files={"file": ("students.xlsx", buf_s.getvalue(), xlsx_mime)},
        headers=_auth_headers(hod_token),
    )
    assert s_imp.status_code == 201
    assert s_imp.json() == {"created": 1, "skipped": 1}

    # 3. Marks template contains both active students
    m_tpl = client.get("/api/v1/marks/template")
    assert m_tpl.status_code == 200
    m_rows = list(load_workbook(BytesIO(m_tpl.content)).active.values)
    assert m_rows[0] == ("USN", "Student Name", "Marks Obtained", "Max Marks")
    assert len(m_rows) == 3

    # 4. Import marks (creates 2, skips blank rows if any, then upserts)
    wb_marks = Workbook()
    ws_marks = wb_marks.active
    ws_marks.append(["USN", "Student Name", "Marks Obtained", "Max Marks"])
    ws_marks.append(["4AD23CS001", "Demo Student", 25, 30])
    ws_marks.append(["4AD23CS099", "Kavya Rao", 27, 30])
    buf_m = BytesIO()
    wb_marks.save(buf_m)

    m_imp = client.post(
        "/api/v1/marks/import",
        data={"subject_code": "CS501", "assessment_name": "IA 1"},
        files={"file": ("marks.xlsx", buf_m.getvalue(), xlsx_mime)},
        headers=_auth_headers(hod_token),
    )
    assert m_imp.status_code == 201
    assert m_imp.json()["created"] == 2
    assert m_imp.json()["updated"] == 0

    # Upsert via second upload
    wb_marks_2 = Workbook()
    ws_marks_2 = wb_marks_2.active
    ws_marks_2.append(["USN", "Marks Obtained", "Max Marks"])
    ws_marks_2.append(["4AD23CS001", 28, 30])
    buf_m2 = BytesIO()
    wb_marks_2.save(buf_m2)

    m_imp_2 = client.post(
        "/api/v1/marks/import",
        data={"subject_code": "CS501", "assessment_name": "IA 1"},
        files={"file": ("marks2.xlsx", buf_m2.getvalue(), xlsx_mime)},
        headers=_auth_headers(hod_token),
    )
    assert m_imp_2.status_code == 201
    assert m_imp_2.json()["updated"] == 1


def test_ml_risk_persistence_reports_and_advisor_access(client):
    hod_token = _register_hod_and_login(client)

    # Create an advisor account
    adv = client.post(
        "/api/v1/auth/register-user",
        json={"email": "advisor@college.edu", "password": "password123", "role": "advisor"},
        headers=_auth_headers(hod_token),
    )
    assert adv.status_code == 201
    advisor_token = client.post(
        "/api/v1/auth/login",
        data={"username": "advisor@college.edu", "password": "password123"},
    ).json()["access_token"]

    # Record low attendance (0/1 => 0%) and low marks (5/30 => 16.7%) => High Risk + auto-notifications
    assert client.post(
        "/api/v1/attendance",
        json={"subject_code": "CS501", "session_date": "2026-12-01", "records": [{"usn": "4AD23CS001", "present": False}]},
    ).status_code == 201
    assert client.post(
        "/api/v1/marks",
        json={"usn": "4AD23CS001", "subject_code": "CS501", "assessment_name": "IA 1", "marks_obtained": 5, "max_marks": 30},
        headers=_auth_headers(hod_token),
    ).status_code == 201

    # ML risk analysis + persistence
    risk = client.get("/api/v1/analytics/risk", headers=_auth_headers(hod_token))
    assert risk.status_code == 200
    assert risk.json()["students"][0]["classifier"] == "ml_logreg_v1"
    assert risk.json()["students"][0]["risk_level"] == "High Risk"

    recomp = client.post("/api/v1/analytics/risk/recompute", headers=_auth_headers(hod_token))
    assert recomp.status_code == 200
    assert recomp.json()["persisted"] == 1

    # Overview includes live trend & recent activity
    ov = client.get("/api/v1/dashboard/overview", headers=_auth_headers(hod_token))
    assert ov.status_code == 200
    assert len(ov.json()["trend"]) >= 1
    assert len(ov.json()["recent_activity"]) >= 1

    # Auto-notifications created for HOD
    hod_notifs = client.get("/api/v1/notifications", headers=_auth_headers(hod_token))
    assert hod_notifs.status_code == 200
    assert len(hod_notifs.json()) >= 1

    # Reports export (Excel & PDF)
    excel_resp = client.get("/api/v1/reports/export/excel", headers=_auth_headers(hod_token))
    assert excel_resp.status_code == 200
    wb = load_workbook(BytesIO(excel_resp.content))
    assert "Risk Summary" in wb.sheetnames
    assert "Attendance" in wb.sheetnames

    pdf_resp = client.get("/api/v1/reports/export/pdf", headers=_auth_headers(hod_token))
    assert pdf_resp.status_code == 200
    assert pdf_resp.content.startswith(b"%PDF-1.4")

    # Advisor access toggle: allowed initially, blocked when disabled by HOD
    assert client.get("/api/v1/analytics/risk", headers=_auth_headers(advisor_token)).status_code == 200
    disabled = client.put("/api/v1/settings/advisor-access", json={"enabled": False}, headers=_auth_headers(hod_token))
    assert disabled.status_code == 200
    assert disabled.json()["enabled"] is False
    assert client.get("/api/v1/analytics/risk", headers=_auth_headers(advisor_token)).status_code == 403

    # Re-enable advisor access & verify HOD user list
    assert client.put("/api/v1/settings/advisor-access", json={"enabled": True}, headers=_auth_headers(hod_token)).status_code == 200
    assert client.get("/api/v1/analytics/risk", headers=_auth_headers(advisor_token)).status_code == 200
    users = client.get("/api/v1/auth/users", headers=_auth_headers(hod_token))
    assert users.status_code == 200
    assert len(users.json()) == 2


