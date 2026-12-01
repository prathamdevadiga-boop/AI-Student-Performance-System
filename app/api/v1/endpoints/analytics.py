"""
Marks, CGPA, Analytics and Risk endpoints.

POST   /api/v1/marks                      – enter/update internal marks
GET    /api/v1/marks?usn=...              – get marks for a student
GET    /api/v1/analytics/attendance       – class-wide attendance summary
GET    /api/v1/analytics/marks            – class-wide marks summary
GET    /api/v1/analytics/risk             – academic risk for all students
GET    /api/v1/students/{usn}/profile     – full academic profile
GET    /api/v1/dashboard/hod             – HOD dashboard summary
"""
from __future__ import annotations

from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.deps import (
    get_current_user,
    require_hod,
    require_hod_or_advisor,
    require_hod_or_advisor_or_teacher,
)
from app.db.session import get_db
from app.models.academic import (
    AcademicRiskResult,
    Attendance,
    InternalMark,
    Notification,
    Student,
    Subject,
    User,
)
from app.schemas.marks import MarkCreate, MarkOut
from app.services.risk import compute_risk

router = APIRouter()


# ---------------------------------------------------------------------------
# Internal Marks
# ---------------------------------------------------------------------------

@router.post("/marks", response_model=MarkOut, status_code=status.HTTP_201_CREATED)
def create_mark(
    payload: MarkCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_hod_or_advisor_or_teacher),
):
    student = db.scalar(select(Student).where(Student.usn == payload.usn.upper()))
    if student is None:
        raise HTTPException(status_code=404, detail="Student not found")
    subject = db.scalar(select(Subject).where(Subject.code == payload.subject_code))
    if subject is None:
        raise HTTPException(status_code=404, detail="Subject not found")

    # Upsert: if same student+subject+assessment exists, update marks
    existing = db.scalar(
        select(InternalMark).where(
            InternalMark.student_id == student.id,
            InternalMark.subject_id == subject.id,
            InternalMark.assessment_name == payload.assessment_name,
        )
    )
    if existing:
        existing.marks_obtained = payload.marks_obtained
        existing.max_marks = payload.max_marks
        db.commit()
        db.refresh(existing)
        return existing

    mark = InternalMark(
        student_id=student.id,
        subject_id=subject.id,
        assessment_name=payload.assessment_name,
        marks_obtained=payload.marks_obtained,
        max_marks=payload.max_marks,
    )
    db.add(mark)
    db.commit()
    db.refresh(mark)
    return mark


@router.get("/marks", response_model=list[MarkOut])
def get_marks(
    usn: str | None = None,
    subject_code: str | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(require_hod_or_advisor_or_teacher),
):
    q = select(InternalMark)
    if usn:
        student = db.scalar(select(Student).where(Student.usn == usn.upper()))
        if student is None:
            raise HTTPException(status_code=404, detail="Student not found")
        q = q.where(InternalMark.student_id == student.id)
    if subject_code:
        subject = db.scalar(select(Subject).where(Subject.code == subject_code))
        if subject is None:
            raise HTTPException(status_code=404, detail="Subject not found")
        q = q.where(InternalMark.subject_id == subject.id)
    return db.scalars(q).all()


# ---------------------------------------------------------------------------
# Attendance Analytics
# ---------------------------------------------------------------------------

@router.get("/analytics/attendance")
def attendance_analytics(
    db: Session = Depends(get_db),
    _: User = Depends(require_hod_or_advisor),
):
    """
    Returns per-student attendance percentages across all subjects.
    Also flags students below 85%.
    """
    rows = db.execute(
        select(
            Student.usn,
            Student.full_name,
            Subject.code.label("subject_code"),
            Subject.name.label("subject_name"),
            func.count(Attendance.id).label("total"),
            func.sum(Attendance.present.cast("int")).label("present_count"),
        )
        .join(Attendance, Attendance.student_id == Student.id)
        .join(Subject, Subject.id == Attendance.subject_id)
        .where(Student.is_active.is_(True))
        .group_by(Student.usn, Student.full_name, Subject.code, Subject.name)
        .order_by(Student.full_name, Subject.code)
    ).all()

    result = []
    alerts = []
    for usn, name, code, subj_name, total, present in rows:
        pct = round(float(present) / float(total) * 100, 1) if total else 0.0
        entry = {
            "usn": usn,
            "full_name": name,
            "subject_code": code,
            "subject_name": subj_name,
            "total_classes": total,
            "present": int(present),
            "attendance_pct": pct,
            "below_85": pct < 85.0,
        }
        result.append(entry)
        if pct < 85.0:
            alerts.append({"usn": usn, "full_name": name, "subject_code": code, "attendance_pct": pct})

    return {"records": result, "alerts": alerts, "alert_count": len(alerts)}


@router.get("/analytics/attendance/student")
def student_attendance(
    usn: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Subject-wise attendance for a single student. Students can only see their own."""
    student = db.scalar(select(Student).where(Student.usn == usn.upper()))
    if student is None:
        raise HTTPException(status_code=404, detail="Student not found")

    # Students can only see their own data
    if current_user.role == "student":
        linked = db.scalar(select(User).where(User.id == current_user.id))
        if student.user_id != current_user.id:
            raise HTTPException(status_code=403, detail="Access denied")

    rows = db.execute(
        select(
            Subject.code,
            Subject.name,
            func.count(Attendance.id).label("total"),
            func.sum(Attendance.present.cast("int")).label("present_count"),
        )
        .join(Attendance, Attendance.subject_id == Subject.id)
        .where(Attendance.student_id == student.id)
        .group_by(Subject.code, Subject.name)
        .order_by(Subject.code)
    ).all()

    subjects = []
    overall_total = 0
    overall_present = 0
    for code, name, total, present in rows:
        pct = round(float(present) / float(total) * 100, 1) if total else 0.0
        subjects.append({
            "subject_code": code,
            "subject_name": name,
            "total_classes": total,
            "present": int(present),
            "attendance_pct": pct,
            "below_85": pct < 85.0,
        })
        overall_total += total
        overall_present += int(present)

    overall_pct = round(overall_present / overall_total * 100, 1) if overall_total else 0.0
    return {
        "usn": student.usn,
        "full_name": student.full_name,
        "overall_attendance_pct": overall_pct,
        "subjects": subjects,
    }


# ---------------------------------------------------------------------------
# Marks Analytics
# ---------------------------------------------------------------------------

@router.get("/analytics/marks")
def marks_analytics(
    subject_code: str | None = None,
    db: Session = Depends(get_db),
    _: User = Depends(require_hod_or_advisor),
):
    """Average marks per assessment per subject."""
    q = (
        select(
            Subject.code,
            Subject.name,
            InternalMark.assessment_name,
            func.avg(
                (InternalMark.marks_obtained / InternalMark.max_marks) * 100
            ).label("avg_pct"),
            func.count(InternalMark.id).label("count"),
        )
        .join(Subject, Subject.id == InternalMark.subject_id)
        .group_by(Subject.code, Subject.name, InternalMark.assessment_name)
        .order_by(Subject.code, InternalMark.assessment_name)
    )
    if subject_code:
        q = q.where(Subject.code == subject_code)

    rows = db.execute(q).all()
    return [
        {
            "subject_code": code,
            "subject_name": name,
            "assessment_name": assessment,
            "average_pct": round(float(avg), 1) if avg else 0.0,
            "student_count": count,
        }
        for code, name, assessment, avg, count in rows
    ]


# ---------------------------------------------------------------------------
# Academic Risk Analysis
# ---------------------------------------------------------------------------

@router.get("/analytics/risk")
def risk_analysis(
    db: Session = Depends(get_db),
    _: User = Depends(require_hod_or_advisor),
):
    """
    Rule-based academic risk classification.
    Categories: Low Risk / Medium Risk / High Risk
    Factors: overall attendance %, average marks %
    """
    students = db.scalars(select(Student).where(Student.is_active.is_(True))).all()
    results = []
    for student in students:
        risk = compute_risk(student, db)
        results.append(risk)

    # Summary
    dist = {"Low Risk": 0, "Medium Risk": 0, "High Risk": 0}
    for r in results:
        dist[r["risk_level"]] = dist.get(r["risk_level"], 0) + 1

    return {"students": results, "distribution": dist, "total": len(results)}


@router.get("/students/{usn}/profile")
def student_profile(
    usn: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Full academic profile: attendance + marks + risk."""
    student = db.scalar(select(Student).where(Student.usn == usn.upper()))
    if student is None:
        raise HTTPException(status_code=404, detail="Student not found")

    # Students can only see their own profile
    if current_user.role == "student" and student.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")

    # Attendance
    att_rows = db.execute(
        select(
            Subject.code,
            Subject.name,
            func.count(Attendance.id),
            func.sum(Attendance.present.cast("int")),
        )
        .join(Attendance, Attendance.subject_id == Subject.id)
        .where(Attendance.student_id == student.id)
        .group_by(Subject.code, Subject.name)
    ).all()

    attendance = []
    for code, name, total, present in att_rows:
        pct = round(float(present) / float(total) * 100, 1) if total else 0.0
        attendance.append({"subject_code": code, "subject_name": name, "total": total, "present": int(present), "pct": pct})

    # Marks
    mark_rows = db.execute(
        select(
            Subject.code,
            Subject.name,
            InternalMark.assessment_name,
            InternalMark.marks_obtained,
            InternalMark.max_marks,
        )
        .join(InternalMark, InternalMark.subject_id == Subject.id)
        .where(InternalMark.student_id == student.id)
        .order_by(Subject.code, InternalMark.assessment_name)
    ).all()

    marks = [
        {"subject_code": code, "subject_name": name, "assessment": assessment,
         "obtained": float(obtained), "max": float(max_m),
         "pct": round(float(obtained) / float(max_m) * 100, 1) if max_m else 0.0}
        for code, name, assessment, obtained, max_m in mark_rows
    ]

    # CGPA estimate
    cgpa = _estimate_cgpa(marks)

    # Risk
    risk = compute_risk(student, db)

    return {
        "student": {
            "usn": student.usn,
            "full_name": student.full_name,
            "email": student.email,
            "semester": student.semester,
        },
        "attendance": attendance,
        "marks": marks,
        "cgpa_estimate": cgpa,
        "risk": risk,
    }


def _estimate_cgpa(marks: list[dict]) -> dict:
    """
    Simple CGPA estimate from internal marks.

    VTU grading scale (approximate):
      ≥ 90 → 10 (O)
      ≥ 80 → 9  (A+)
      ≥ 70 → 8  (A)
      ≥ 60 → 7  (B+)
      ≥ 55 → 6  (B)
      ≥ 50 → 5  (C)
      ≥ 40 → 4  (P)
      < 40 → 0  (F)
    """
    if not marks:
        return {"cgpa": None, "note": "No marks data available"}

    def pct_to_grade_point(pct: float) -> float:
        if pct >= 90: return 10
        if pct >= 80: return 9
        if pct >= 70: return 8
        if pct >= 60: return 7
        if pct >= 55: return 6
        if pct >= 50: return 5
        if pct >= 40: return 4
        return 0

    # Average marks per subject
    subject_avgs: dict[str, list[float]] = {}
    for m in marks:
        subject_avgs.setdefault(m["subject_code"], []).append(m["pct"])

    grade_points = []
    for code, pcts in subject_avgs.items():
        avg_pct = sum(pcts) / len(pcts)
        grade_points.append(pct_to_grade_point(avg_pct))

    if not grade_points:
        return {"cgpa": None, "note": "No marks data available"}

    cgpa = round(sum(grade_points) / len(grade_points), 2)
    return {
        "cgpa": cgpa,
        "subjects_counted": len(grade_points),
        "note": "Estimated from internal marks using VTU grade scale. Final CGPA includes semester exams.",
    }


# ---------------------------------------------------------------------------
# HOD Dashboard
# ---------------------------------------------------------------------------

@router.get("/dashboard/hod")
def hod_dashboard(
    db: Session = Depends(get_db),
    _: User = Depends(require_hod),
):
    total_students = db.scalar(select(func.count(Student.id)).where(Student.is_active.is_(True))) or 0
    total_subjects = db.scalar(select(func.count(Subject.id))) or 0

    # Attendance alerts
    att_rows = db.execute(
        select(
            Student.usn,
            Student.full_name,
            Subject.code,
            func.count(Attendance.id).label("total"),
            func.sum(Attendance.present.cast("int")).label("present"),
        )
        .join(Attendance, Attendance.student_id == Student.id)
        .join(Subject, Subject.id == Attendance.subject_id)
        .where(Student.is_active.is_(True))
        .group_by(Student.usn, Student.full_name, Subject.code)
        .having(
            func.sum(Attendance.present.cast("int")) * 100.0 / func.count(Attendance.id) < 85
        )
    ).all()

    attendance_alerts = len(att_rows)

    # Risk distribution
    students = db.scalars(select(Student).where(Student.is_active.is_(True))).all()
    risk_dist = {"Low Risk": 0, "Medium Risk": 0, "High Risk": 0}
    for s in students:
        r = compute_risk(s, db)
        risk_dist[r["risk_level"]] = risk_dist.get(r["risk_level"], 0) + 1

    return {
        "total_students": total_students,
        "total_subjects": total_subjects,
        "attendance_alerts": attendance_alerts,
        "risk_distribution": risk_dist,
    }


@router.get("/dashboard/student")
def student_dashboard(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Student's own dashboard — attendance + marks + risk summary."""
    student = db.scalar(select(Student).where(Student.user_id == current_user.id))
    if student is None:
        raise HTTPException(status_code=404, detail="No student record linked to your account")
    return student_profile(student.usn, db, current_user)


# ---------------------------------------------------------------------------
# Notifications
# ---------------------------------------------------------------------------

@router.get("/notifications")
def get_notifications(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = db.scalars(
        select(Notification)
        .where(Notification.user_id == current_user.id)
        .order_by(Notification.created_at.desc())
        .limit(50)
    ).all()
    return [
        {
            "id": n.id,
            "title": n.title,
            "body": n.body,
            "read": n.read_at is not None,
            "created_at": n.created_at,
        }
        for n in rows
    ]
