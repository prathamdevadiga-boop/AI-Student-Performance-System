"""
Marks, CGPA, Analytics and Risk endpoints.

POST   /api/v1/marks                      – enter/update internal marks
GET    /api/v1/marks?usn=...              – get marks for a student or subject
GET    /api/v1/analytics/attendance       – class-wide attendance summary
GET    /api/v1/analytics/attendance/student – subject-wise attendance for one student
GET    /api/v1/analytics/marks            – class-wide marks summary
GET    /api/v1/analytics/risk             – academic risk for all students
GET    /api/v1/students/{usn}/profile     – full academic profile
GET    /api/v1/dashboard/hod              – HOD dashboard summary
GET    /api/v1/dashboard/overview         – Department overview for faculty/HOD
GET    /api/v1/dashboard/student          – Student's own dashboard
GET    /api/v1/notifications              – Notifications for current user
POST   /api/v1/notifications/read-all     – Mark all notifications read
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import Integer, cast, func, select
from sqlalchemy.orm import Session

from app.core.deps import (
    get_current_user,
    require_hod,
    require_hod_or_advisor,
    require_hod_or_advisor_or_teacher,
)
from app.db.session import get_db
from app.models.academic import (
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


def _serialize_mark(mark: InternalMark, student: Student, subject: Subject) -> dict:
    return {
        "id": mark.id,
        "student_id": mark.student_id,
        "subject_id": mark.subject_id,
        "usn": student.usn,
        "student_name": student.full_name,
        "subject_code": subject.code,
        "subject_name": subject.name,
        "assessment_name": mark.assessment_name,
        "marks_obtained": mark.marks_obtained,
        "max_marks": mark.max_marks,
    }


# ---------------------------------------------------------------------------
# Internal Marks
# ---------------------------------------------------------------------------

@router.post("/marks", response_model=MarkOut, status_code=status.HTTP_201_CREATED)
def create_mark(
    payload: MarkCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_hod_or_advisor_or_teacher),
):
    student = db.scalar(select(Student).where(Student.usn == payload.usn))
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
        return _serialize_mark(existing, student, subject)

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
    return _serialize_mark(mark, student, subject)


@router.get("/marks", response_model=list[MarkOut])
def get_marks(
    usn: str | None = None,
    subject_code: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = (
        select(InternalMark, Student, Subject)
        .join(Student, Student.id == InternalMark.student_id)
        .join(Subject, Subject.id == InternalMark.subject_id)
    )

    if current_user.role == "student":
        own_student = db.scalar(select(Student).where(Student.user_id == current_user.id))
        if own_student is None:
            raise HTTPException(status_code=404, detail="No student record linked to your account")
        if usn and usn.strip().upper() != own_student.usn:
            raise HTTPException(status_code=403, detail="Access denied")
        q = q.where(InternalMark.student_id == own_student.id)
    elif usn:
        student = db.scalar(select(Student).where(Student.usn == usn.strip().upper()))
        if student is None:
            raise HTTPException(status_code=404, detail="Student not found")
        q = q.where(InternalMark.student_id == student.id)

    if subject_code:
        subject = db.scalar(select(Subject).where(Subject.code == subject_code.strip().upper()))
        if subject is None:
            raise HTTPException(status_code=404, detail="Subject not found")
        q = q.where(InternalMark.subject_id == subject.id)

    rows = db.execute(q.order_by(Student.usn, Subject.code, InternalMark.assessment_name)).all()
    return [_serialize_mark(mark, student, subject) for mark, student, subject in rows]


# ---------------------------------------------------------------------------
# Attendance Analytics
# ---------------------------------------------------------------------------

@router.get("/analytics/attendance")
def attendance_analytics(
    db: Session = Depends(get_db),
    _: User = Depends(require_hod_or_advisor_or_teacher),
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
            func.sum(cast(Attendance.present, Integer)).label("present_count"),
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
    student = db.scalar(select(Student).where(Student.usn == usn.strip().upper()))
    if student is None:
        raise HTTPException(status_code=404, detail="Student not found")

    if current_user.role == "student" and student.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")

    rows = db.execute(
        select(
            Subject.code,
            Subject.name,
            func.count(Attendance.id).label("total"),
            func.sum(cast(Attendance.present, Integer)).label("present_count"),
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
    _: User = Depends(require_hod_or_advisor_or_teacher),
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
        q = q.where(Subject.code == subject_code.strip().upper())

    rows = db.execute(q).all()
    return [
        {
            "subject_code": code,
            "subject_name": name,
            "assessment_name": assessment,
            "average_pct": round(float(avg), 1) if avg is not None else 0.0,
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
    _: User = Depends(require_hod_or_advisor_or_teacher),
):
    """
    Rule-based academic risk classification.
    Categories: Low Risk / Medium Risk / High Risk
    Factors: overall attendance %, average marks %
    """
    students = db.scalars(
        select(Student).where(Student.is_active.is_(True)).order_by(Student.usn)
    ).all()
    results = [compute_risk(student, db) for student in students]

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
    """Full academic profile: attendance + marks + CGPA estimate + risk."""
    student = db.scalar(select(Student).where(Student.usn == usn.strip().upper()))
    if student is None:
        raise HTTPException(status_code=404, detail="Student not found")

    if current_user.role == "student" and student.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")

    att_rows = db.execute(
        select(
            Subject.code,
            Subject.name,
            func.count(Attendance.id),
            func.sum(cast(Attendance.present, Integer)),
        )
        .join(Attendance, Attendance.subject_id == Subject.id)
        .where(Attendance.student_id == student.id)
        .group_by(Subject.code, Subject.name)
        .order_by(Subject.code)
    ).all()

    attendance = []
    for code, name, total, present in att_rows:
        pct = round(float(present) / float(total) * 100, 1) if total else 0.0
        attendance.append({
            "subject_code": code,
            "subject_name": name,
            "total": total,
            "present": int(present),
            "pct": pct,
        })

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
        {
            "subject_code": code,
            "subject_name": name,
            "assessment": assessment,
            "obtained": float(obtained),
            "max": float(max_m),
            "pct": round(float(obtained) / float(max_m) * 100, 1) if max_m else 0.0,
        }
        for code, name, assessment, obtained, max_m in mark_rows
    ]

    cgpa = _estimate_cgpa(marks)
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


def _pct_to_grade_point(pct: float) -> float:
    if pct >= 90:
        return 10
    if pct >= 80:
        return 9
    if pct >= 70:
        return 8
    if pct >= 60:
        return 7
    if pct >= 55:
        return 6
    if pct >= 50:
        return 5
    if pct >= 40:
        return 4
    return 0


def _estimate_cgpa(marks: list[dict]) -> dict:
    """Simple CGPA estimate from internal marks using VTU grading scale."""
    if not marks:
        return {"cgpa": None, "note": "No marks data available"}

    subject_avgs: dict[str, list[float]] = {}
    for m in marks:
        subject_avgs.setdefault(m["subject_code"], []).append(m["pct"])

    grade_points = [
        _pct_to_grade_point(sum(pcts) / len(pcts))
        for pcts in subject_avgs.values()
        if pcts
    ]

    if not grade_points:
        return {"cgpa": None, "note": "No marks data available"}

    cgpa = round(sum(grade_points) / len(grade_points), 2)
    return {
        "cgpa": cgpa,
        "subjects_counted": len(grade_points),
        "note": "Estimated from internal marks using VTU grade scale. Final CGPA includes semester exams.",
    }


# ---------------------------------------------------------------------------
# Department & Student Dashboards
# ---------------------------------------------------------------------------

def _build_department_summary(db: Session) -> dict:
    total_students = db.scalar(select(func.count(Student.id)).where(Student.is_active.is_(True))) or 0
    total_subjects = db.scalar(select(func.count(Subject.id))) or 0

    att_alerts = db.execute(
        select(Student.usn, Subject.code)
        .join(Attendance, Attendance.student_id == Student.id)
        .join(Subject, Subject.id == Attendance.subject_id)
        .where(Student.is_active.is_(True))
        .group_by(Student.usn, Subject.code)
        .having(
            func.sum(cast(Attendance.present, Integer)) * 100.0 / func.count(Attendance.id) < 85
        )
    ).all()

    students = db.scalars(select(Student).where(Student.is_active.is_(True))).all()
    risk_dist = {"Low Risk": 0, "Medium Risk": 0, "High Risk": 0}
    att_values: list[float] = []
    mark_values: list[float] = []
    for s in students:
        r = compute_risk(s, db)
        risk_dist[r["risk_level"]] = risk_dist.get(r["risk_level"], 0) + 1
        if r["attendance_pct"] is not None:
            att_values.append(r["attendance_pct"])
        if r["avg_marks_pct"] is not None:
            mark_values.append(r["avg_marks_pct"])

    avg_att = round(sum(att_values) / len(att_values), 1) if att_values else 0.0
    avg_marks = round(sum(mark_values) / len(mark_values), 1) if mark_values else 0.0
    class_cgpa = round(sum(_pct_to_grade_point(m) for m in mark_values) / len(mark_values), 2) if mark_values else 0.0

    # Per-subject averages
    subj_rows = db.execute(select(Subject).order_by(Subject.code)).all()
    att_by_subj = dict(
        db.execute(
            select(
                Subject.code,
                func.sum(cast(Attendance.present, Integer)) * 100.0 / func.count(Attendance.id),
            )
            .join(Attendance, Attendance.subject_id == Subject.id)
            .group_by(Subject.code)
        ).all()
    )
    marks_by_subj = dict(
        db.execute(
            select(
                Subject.code,
                func.avg((InternalMark.marks_obtained / InternalMark.max_marks) * 100),
            )
            .join(InternalMark, InternalMark.subject_id == Subject.id)
            .group_by(Subject.code)
        ).all()
    )
    subject_summary = [
        {
            "code": subj.code,
            "name": subj.name,
            "semester": subj.semester,
            "attendance_pct": round(float(att_by_subj[subj.code]), 1) if subj.code in att_by_subj and att_by_subj[subj.code] is not None else 0.0,
            "average_marks_pct": round(float(marks_by_subj[subj.code]), 1) if subj.code in marks_by_subj and marks_by_subj[subj.code] is not None else 0.0,
        }
        for (subj,) in subj_rows
    ]

    return {
        "total_students": total_students,
        "total_subjects": total_subjects,
        "attendance_alerts": len(att_alerts),
        "risk_distribution": risk_dist,
        "average_attendance_pct": avg_att,
        "average_marks_pct": avg_marks,
        "class_average_cgpa": class_cgpa,
        "subjects": subject_summary,
    }


@router.get("/dashboard/hod")
def hod_dashboard(
    db: Session = Depends(get_db),
    _: User = Depends(require_hod),
):
    return _build_department_summary(db)


@router.get("/dashboard/overview")
def department_overview(
    db: Session = Depends(get_db),
    _: User = Depends(require_hod_or_advisor_or_teacher),
):
    return _build_department_summary(db)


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


@router.post("/notifications/read-all")
def mark_all_notifications_read(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    now = datetime.now(timezone.utc)
    rows = db.scalars(
        select(Notification).where(
            Notification.user_id == current_user.id,
            Notification.read_at.is_(None),
        )
    ).all()
    for n in rows:
        n.read_at = now
    db.commit()
    return {"updated": len(rows)}


@router.post("/notifications/{notification_id}/read")
def mark_notification_read(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    notification = db.scalar(
        select(Notification).where(
            Notification.id == notification_id,
            Notification.user_id == current_user.id,
        )
    )
    if notification is None:
        raise HTTPException(status_code=404, detail="Notification not found")
    if notification.read_at is None:
        notification.read_at = datetime.now(timezone.utc)
        db.commit()
    return {"id": notification.id, "read": True}
