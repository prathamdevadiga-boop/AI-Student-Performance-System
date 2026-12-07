from datetime import date
from typing import Optional

import pandas as pd
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.deps import require_hod, require_hod_or_advisor_or_teacher
from app.db.session import get_db
from app.models import Attendance, Student, Subject
from app.models.academic import User
from app.schemas.academic import AttendanceBatch, StudentCreate, StudentOut, StudentUpdate, SubjectCreate, SubjectOut
from app.services.notifications import notify_low_attendance
from app.utils.excel import read_xlsx_dataframe, workbook_to_bytes

router = APIRouter()


@router.get("/attendance/template")
def attendance_template(db: Session = Depends(get_db)):
    students = db.scalars(select(Student).where(Student.is_active.is_(True)).order_by(Student.usn)).all()
    output = workbook_to_bytes(
        "Attendance",
        ["USN", "Student Name", "Attendance Status"],
        [[student.usn, student.full_name, ""] for student in students],
    )
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="attendance-template.xlsx"'},
    )


@router.get("/students", response_model=list[StudentOut])
def list_students(
    search: Optional[str] = Query(None, description="Search by USN or name"),
    db: Session = Depends(get_db),
):
    q = select(Student).where(Student.is_active.is_(True))
    if search:
        term = f"%{search}%"
        q = q.where(Student.usn.ilike(term) | Student.full_name.ilike(term))
    return db.scalars(q.order_by(Student.full_name)).all()


@router.get("/students/template")
def students_template():
    output = workbook_to_bytes(
        "Students",
        ["USN", "Full Name", "Email", "Semester"],
        [],
    )
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="students-template.xlsx"'},
    )


@router.post("/students/import", status_code=status.HTTP_201_CREATED)
async def import_students(
    file: UploadFile = File(),
    db: Session = Depends(get_db),
    _: User = Depends(require_hod_or_advisor_or_teacher),
):
    frame = await read_xlsx_dataframe(file, {"USN", "Full Name", "Email", "Semester"})
    parsed: list[StudentCreate] = []
    seen_usns: set[str] = set()
    seen_emails: set[str] = set()

    for row_number, row in enumerate(
        frame[["USN", "Full Name", "Email", "Semester"]].itertuples(index=False, name=None),
        start=2,
    ):
        raw_usn, raw_name, raw_email, raw_sem = row
        if pd.isna(raw_usn) or pd.isna(raw_name) or pd.isna(raw_email) or pd.isna(raw_sem):
            raise HTTPException(status_code=422, detail=f"Row {row_number}: Missing required student value")
        try:
            item = StudentCreate(
                usn=str(raw_usn).strip().upper(),
                full_name=str(raw_name).strip(),
                email=str(raw_email).strip().lower(),
                semester=int(raw_sem),
            )
        except (ValidationError, ValueError, TypeError) as exc:
            raise HTTPException(status_code=422, detail=f"Row {row_number}: Invalid student fields") from exc
        if item.usn in seen_usns:
            raise HTTPException(status_code=422, detail=f"Row {row_number}: Duplicate USN {item.usn} in workbook")
        if item.email in seen_emails:
            raise HTTPException(status_code=422, detail=f"Row {row_number}: Duplicate email {item.email} in workbook")
        seen_usns.add(item.usn)
        seen_emails.add(item.email)
        parsed.append(item)

    if not parsed:
        raise HTTPException(status_code=422, detail="Workbook has no student rows")

    existing_by_usn = {
        s.usn.upper(): s
        for s in db.scalars(select(Student).where(Student.usn.in_(list(seen_usns)))).all()
    }
    existing_emails = {
        s.email.lower(): s.usn.upper()
        for s in db.scalars(select(Student).where(Student.email.in_(list(seen_emails)))).all()
    }

    created = 0
    skipped = 0
    for item in parsed:
        if item.usn in existing_by_usn:
            skipped += 1
            continue
        if item.email in existing_emails:
            raise HTTPException(
                status_code=409,
                detail=f"Email {item.email} already belongs to student {existing_emails[item.email]}",
            )
        db.add(Student(**item.model_dump()))
        created += 1

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Student import conflicted with existing records") from exc

    return {"created": created, "skipped": skipped}


@router.get("/students/{usn}", response_model=StudentOut)
def get_student(usn: str, db: Session = Depends(get_db)):
    student = db.scalar(select(Student).where(Student.usn == usn.upper(), Student.is_active.is_(True)))
    if student is None:
        raise HTTPException(status_code=404, detail="Student not found")
    return student


@router.post("/students", response_model=StudentOut, status_code=status.HTTP_201_CREATED)
def create_student(
    payload: StudentCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_hod_or_advisor_or_teacher),
):
    data = payload.model_dump()
    data["usn"] = data["usn"].strip().upper()
    student = Student(**data)
    db.add(student)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="USN or email already exists") from exc
    db.refresh(student)
    return student


@router.patch("/students/{usn}", response_model=StudentOut)
def update_student(
    usn: str,
    payload: StudentUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_hod_or_advisor_or_teacher),
):
    student = db.scalar(select(Student).where(Student.usn == usn.upper()))
    if student is None:
        raise HTTPException(status_code=404, detail="Student not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(student, field, value)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Email already in use") from exc
    db.refresh(student)
    return student


@router.delete("/students/{usn}", status_code=status.HTTP_204_NO_CONTENT)
def delete_student(
    usn: str,
    db: Session = Depends(get_db),
    _: User = Depends(require_hod),
):
    student = db.scalar(select(Student).where(Student.usn == usn.upper()))
    if student is None:
        raise HTTPException(status_code=404, detail="Student not found")
    student.is_active = False   # soft delete
    db.commit()


@router.get("/subjects", response_model=list[SubjectOut])
def list_subjects(db: Session = Depends(get_db)):
    return db.scalars(select(Subject).order_by(Subject.code)).all()


@router.post("/subjects", response_model=SubjectOut, status_code=status.HTTP_201_CREATED)
def create_subject(
    payload: SubjectCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_hod),
):
    subject = Subject(code=payload.code.strip().upper(), name=payload.name.strip(), semester=payload.semester)
    db.add(subject)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Subject code already exists") from exc
    db.refresh(subject)
    return subject


@router.get("/attendance")
def get_attendance(subject_code: str, session_date: date, db: Session = Depends(get_db)):
    subject = db.scalar(select(Subject).where(Subject.code == subject_code))
    if subject is None:
        raise HTTPException(status_code=404, detail="Subject not found")
    rows = db.execute(
        select(Student.usn, Attendance.present)
        .join(Attendance, Attendance.student_id == Student.id)
        .where(Attendance.subject_id == subject.id, Attendance.session_date == session_date)
    ).all()
    return {"subject_code": subject_code, "session_date": session_date, "records": [{"usn": usn, "present": present} for usn, present in rows]}


@router.post("/attendance", status_code=status.HTTP_201_CREATED)
def save_attendance(payload: AttendanceBatch, db: Session = Depends(get_db)):
    return _save_attendance(payload, db, source="manual")


@router.post("/attendance/import", status_code=status.HTTP_201_CREATED)
async def import_attendance(
    subject_code: str = Form(min_length=1, max_length=20),
    session_date: date = Form(),
    file: UploadFile = File(),
    db: Session = Depends(get_db),
):
    frame = await read_xlsx_dataframe(file, {"USN", "Attendance Status"})
    records = []
    for row_number, row in enumerate(frame[["USN", "Attendance Status"]].itertuples(index=False, name=None), start=2):
        usn, status_value = row
        if pd.isna(usn) or pd.isna(status_value):
            raise HTTPException(status_code=422, detail=f"Missing USN or Attendance Status on row {row_number}")
        value = str(status_value).strip().lower()
        if value not in {"present", "absent"}:
            raise HTTPException(status_code=422, detail=f"Row {row_number}: Attendance Status must be Present or Absent")
        records.append({"usn": str(usn).strip().upper(), "present": value == "present"})
    if not records:
        raise HTTPException(status_code=422, detail="Workbook has no attendance rows")
    payload = AttendanceBatch(subject_code=subject_code, session_date=session_date, records=records)
    return _save_attendance(payload, db, source="excel")


def _save_attendance(payload: AttendanceBatch, db: Session, source: str):
    if len({item.usn.upper() for item in payload.records}) != len(payload.records):
        raise HTTPException(status_code=422, detail="Each USN may appear only once in a session")
    subject = db.scalar(select(Subject).where(Subject.code == payload.subject_code))
    if subject is None:
        raise HTTPException(status_code=404, detail="Subject not found")
    usns = [item.usn.upper() for item in payload.records]
    students = db.scalars(select(Student).where(Student.usn.in_(usns))).all()
    by_usn = {student.usn.upper(): student for student in students}
    unknown = sorted(set(usns) - set(by_usn))
    if unknown:
        raise HTTPException(status_code=422, detail={"unknown_usns": unknown})
    already = db.scalar(
        select(Attendance.id).where(
            Attendance.subject_id == subject.id,
            Attendance.session_date == payload.session_date,
            Attendance.student_id.in_([by_usn[usn].id for usn in usns]),
        ).limit(1)
    )
    if already is not None:
        raise HTTPException(status_code=409, detail="Attendance already exists for one or more students in this session; existing records were not changed")
    student_ids = [by_usn[item.usn.upper()].id for item in payload.records]
    db.add_all([
        Attendance(student_id=by_usn[item.usn.upper()].id, subject_id=subject.id, session_date=payload.session_date, present=item.present, source=source)
        for item in payload.records
    ])
    try:
        db.flush()
        notify_low_attendance(db, student_ids, subject)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Attendance session conflicts with existing records; nothing was changed") from exc
    return {"created": len(payload.records), "subject_code": payload.subject_code, "session_date": payload.session_date}
