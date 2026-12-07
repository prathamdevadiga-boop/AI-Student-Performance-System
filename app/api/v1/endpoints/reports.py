"""Downloadable Excel (.xlsx) and PDF academic report endpoints."""
from __future__ import annotations

from datetime import date, datetime
from io import BytesIO

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from openpyxl import Workbook
from sqlalchemy import Integer, cast, func, select
from sqlalchemy.orm import Session

from app.core.deps import require_hod_or_advisor_or_teacher
from app.db.session import get_db
from app.models.academic import Attendance, InternalMark, Student, Subject, User
from app.services.risk import compute_risk
from app.utils.pdf import build_report_pdf

router = APIRouter(prefix="/reports", tags=["reports"])


def _collect_report_rows(
    db: Session,
    subject_code: str | None = None,
    risk_level: str | None = None,
    from_date: date | None = None,
    to_date: date | None = None,
) -> dict:
    students = db.scalars(
        select(Student).where(Student.is_active.is_(True)).order_by(Student.usn)
    ).all()
    risk_rows = [compute_risk(s, db) for s in students]
    if risk_level and risk_level != "All risk categories":
        norm_risk = risk_level.replace(" risk", " Risk").strip()
        risk_rows = [r for r in risk_rows if r["risk_level"].lower() == norm_risk.lower()]

    att_q = (
        select(
            Student.usn,
            Student.full_name,
            Subject.code,
            Subject.name,
            func.count(Attendance.id).label("total"),
            func.sum(cast(Attendance.present, Integer)).label("present"),
        )
        .join(Attendance, Attendance.student_id == Student.id)
        .join(Subject, Subject.id == Attendance.subject_id)
        .where(Student.is_active.is_(True))
    )
    if subject_code and subject_code != "All subjects":
        att_q = att_q.where(Subject.code == subject_code.split("·")[0].strip().upper())
    if from_date:
        att_q = att_q.where(Attendance.session_date >= from_date)
    if to_date:
        att_q = att_q.where(Attendance.session_date <= to_date)
    att_rows = db.execute(
        att_q.group_by(Student.usn, Student.full_name, Subject.code, Subject.name).order_by(Student.usn, Subject.code)
    ).all()

    marks_q = (
        select(
            Student.usn,
            Student.full_name,
            Subject.code,
            Subject.name,
            InternalMark.assessment_name,
            InternalMark.marks_obtained,
            InternalMark.max_marks,
        )
        .join(Student, Student.id == InternalMark.student_id)
        .join(Subject, Subject.id == InternalMark.subject_id)
        .where(Student.is_active.is_(True))
    )
    if subject_code and subject_code != "All subjects":
        marks_q = marks_q.where(Subject.code == subject_code.split("·")[0].strip().upper())
    mark_rows = db.execute(
        marks_q.order_by(Student.usn, Subject.code, InternalMark.assessment_name)
    ).all()

    return {"risk": risk_rows, "attendance": att_rows, "marks": mark_rows}


@router.get("/export/excel")
def export_report_excel(
    report_type: str = Query("Overall class performance"),
    subject_code: str | None = Query(None),
    risk_level: str | None = Query(None),
    from_date: date | None = Query(None),
    to_date: date | None = Query(None),
    db: Session = Depends(get_db),
    _: User = Depends(require_hod_or_advisor_or_teacher),
):
    data = _collect_report_rows(db, subject_code, risk_level, from_date, to_date)
    wb = Workbook()

    # Sheet 1: Risk & Summary
    ws_risk = wb.active
    ws_risk.title = "Risk Summary"
    ws_risk.append(["Report Type", report_type, "Generated", datetime.now().strftime("%Y-%m-%d %H:%M")])
    ws_risk.append([])
    ws_risk.append(["USN", "Student Name", "Semester", "Attendance %", "Marks Avg %", "Risk Level", "Risk Score", "Factors"])
    for r in data["risk"]:
        ws_risk.append([
            r["usn"],
            r["full_name"],
            r["semester"],
            r["attendance_pct"] if r["attendance_pct"] is not None else "N/A",
            r["avg_marks_pct"] if r["avg_marks_pct"] is not None else "N/A",
            r["risk_level"],
            r["risk_score"],
            "; ".join(r["factors"]),
        ])

    # Sheet 2: Attendance
    ws_att = wb.create_sheet("Attendance")
    ws_att.append(["USN", "Student Name", "Subject Code", "Subject Name", "Present", "Total", "Attendance %"])
    for usn, name, code, subj_name, total, present in data["attendance"]:
        pct = round(float(present or 0) / float(total) * 100, 1) if total else 0.0
        ws_att.append([usn, name, code, subj_name, int(present or 0), total, pct])

    # Sheet 3: Internal Marks
    ws_marks = wb.create_sheet("Internal Marks")
    ws_marks.append(["USN", "Student Name", "Subject Code", "Subject Name", "Assessment", "Obtained", "Max Marks", "%"])
    for usn, name, code, subj_name, assessment, obtained, max_m in data["marks"]:
        pct = round(float(obtained) / float(max_m) * 100, 1) if max_m else 0.0
        ws_marks.append([usn, name, code, subj_name, assessment, float(obtained), float(max_m), pct])

    output = BytesIO()
    wb.save(output)
    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="edutrack-academic-report.xlsx"'},
    )


@router.get("/export/pdf")
def export_report_pdf(
    report_type: str = Query("Overall class performance"),
    subject_code: str | None = Query(None),
    risk_level: str | None = Query(None),
    from_date: date | None = Query(None),
    to_date: date | None = Query(None),
    db: Session = Depends(get_db),
    _: User = Depends(require_hod_or_advisor_or_teacher),
):
    data = _collect_report_rows(db, subject_code, risk_level, from_date, to_date)
    subtitle = (
        f"Report: {report_type} | Subject: {subject_code or 'All'} | "
        f"Risk: {risk_level or 'All'} | Generated: {datetime.now().strftime('%Y-%m-%d %H:%M')}"
    )
    lines: list[str] = [
        "USN          Student Name              Att%    Marks%   Risk Level    Score   Key Factor",
        "-" * 96,
    ]
    for r in data["risk"]:
        att = f"{r['attendance_pct']}%" if r["attendance_pct"] is not None else "N/A"
        mrk = f"{r['avg_marks_pct']}%" if r["avg_marks_pct"] is not None else "N/A"
        factor = r["factors"][0] if r["factors"] else "-"
        lines.append(
            f"{r['usn']:<12} {r['full_name'][:23]:<24} {att:<7} {mrk:<8} {r['risk_level']:<13} {str(r['risk_score']):<7} {factor[:32]}"
        )

    pdf_buf = build_report_pdf("EduTrack AI - Academic Performance Report", subtitle, lines)
    return StreamingResponse(
        pdf_buf,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="edutrack-academic-report.pdf"'},
    )
