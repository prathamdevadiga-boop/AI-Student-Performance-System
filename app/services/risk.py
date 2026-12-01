"""
Rule-based academic risk analysis.

Risk categories
---------------
Low Risk    – attendance ≥ 85% AND average marks ≥ 60%
Medium Risk – attendance ≥ 75% OR average marks ≥ 50%  (but not Low)
High Risk   – everything else

This is an explainable rule-based classifier.
The module is structured so a Scikit-learn model can be dropped in later:
  replace `compute_risk` with a version that calls `model.predict()`.
"""
from __future__ import annotations

from sqlalchemy import Integer, cast, func, select
from sqlalchemy.orm import Session

from app.models.academic import Attendance, InternalMark, Student


def compute_risk(student: Student, db: Session) -> dict:
    # --- Attendance ---
    att = db.execute(
        select(
            func.count(Attendance.id).label("total"),
            func.sum(cast(Attendance.present, Integer)).label("present"),
        ).where(Attendance.student_id == student.id)
    ).one()
    total_classes = att.total or 0
    present_classes = int(att.present or 0)
    attendance_pct = round(present_classes / total_classes * 100, 1) if total_classes else None

    # --- Marks ---
    mark_rows = db.execute(
        select(
            InternalMark.marks_obtained,
            InternalMark.max_marks,
        ).where(InternalMark.student_id == student.id)
    ).all()
    if mark_rows:
        avg_mark_pct = round(
            sum(float(r.marks_obtained) / float(r.max_marks) * 100 for r in mark_rows) / len(mark_rows), 1
        )
    else:
        avg_mark_pct = None

    # --- Classification ---
    factors: list[str] = []
    if attendance_pct is not None:
        if attendance_pct < 75:
            factors.append(f"Attendance critically low ({attendance_pct}%)")
        elif attendance_pct < 85:
            factors.append(f"Attendance below 85% ({attendance_pct}%)")
    else:
        factors.append("No attendance data recorded")

    if avg_mark_pct is not None:
        if avg_mark_pct < 40:
            factors.append(f"Average marks critically low ({avg_mark_pct}%)")
        elif avg_mark_pct < 60:
            factors.append(f"Average marks below 60% ({avg_mark_pct}%)")
    else:
        factors.append("No marks data recorded")

    att_ok = attendance_pct is not None and attendance_pct >= 85
    marks_ok = avg_mark_pct is not None and avg_mark_pct >= 60
    att_warn = attendance_pct is not None and attendance_pct >= 75
    marks_warn = avg_mark_pct is not None and avg_mark_pct >= 50

    if att_ok and marks_ok:
        risk_level = "Low Risk"
    elif att_warn or marks_warn:
        risk_level = "Medium Risk"
    else:
        risk_level = "High Risk"

    # Compute a numeric score 0–100 (higher = riskier) for future ML use
    att_score = max(0, 100 - (attendance_pct or 0))
    marks_score = max(0, 100 - (avg_mark_pct or 0))
    risk_score = round((att_score * 0.6 + marks_score * 0.4), 1)

    return {
        "usn": student.usn,
        "full_name": student.full_name,
        "semester": student.semester,
        "attendance_pct": attendance_pct,
        "avg_marks_pct": avg_mark_pct,
        "risk_level": risk_level,
        "risk_score": risk_score,
        "factors": factors,
        "classifier": "rule_based_v1",
    }
