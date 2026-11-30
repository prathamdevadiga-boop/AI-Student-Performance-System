from io import BytesIO

from openpyxl import Workbook, load_workbook


def test_health_reports_database_connection(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "connected"}


def test_manual_attendance_persists_and_rejects_duplicate(client):
    payload = {
        "subject_code": "CS501",
        "session_date": "2026-11-24",
        "records": [{"usn": "4AD23CS001", "present": True}],
    }
    saved = client.post("/api/v1/attendance", json=payload)
    assert saved.status_code == 201
    assert saved.json()["created"] == 1

    duplicate = client.post("/api/v1/attendance", json=payload)
    assert duplicate.status_code == 409

    session = client.get("/api/v1/attendance", params={"subject_code": "CS501", "session_date": "2026-11-24"})
    assert session.json()["records"] == [{"usn": "4AD23CS001", "present": True}]


def test_excel_import_uses_same_attendance_table(client):
    workbook = Workbook()
    sheet = workbook.active
    sheet.append(["USN", "Student Name", "Attendance Status"])
    sheet.append(["4AD23CS001", "Demo Student", "Absent"])
    stream = BytesIO()
    workbook.save(stream)

    response = client.post(
        "/api/v1/attendance/import",
        data={"subject_code": "CS501", "session_date": "2026-11-25"},
        files={"file": ("attendance.xlsx", stream.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert response.status_code == 201
    assert response.json()["created"] == 1

    session = client.get("/api/v1/attendance", params={"subject_code": "CS501", "session_date": "2026-11-25"})
    assert session.json()["records"] == [{"usn": "4AD23CS001", "present": False}]


def test_template_is_an_xlsx_workbook_populated_from_students(client):
    response = client.get("/api/v1/attendance/template")
    assert response.status_code == 200
    workbook = load_workbook(BytesIO(response.content))
    rows = list(workbook.active.values)
    assert rows[0] == ("USN", "Student Name", "Attendance Status")
    assert rows[1] == ("4AD23CS001", "Demo Student", None)
