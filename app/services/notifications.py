"""Automatic notification helpers for low attendance and high academic risk."""
from __future__ import annotations

from sqlalchemy import Integer, cast, func, select
from sqlalchemy.orm import Session

from app.models.academic import Attendance, Notification, Student, Subject, User
from app.services.risk import compute_risk


def _add_unique_notification(db: Session, user_id: int, title: str, body: str) -> None:
    existing = db.scalar(
        select(Notification.id).where(
            Notification.user_id == user_id,
            Notification.title == title,
            Notification.body == body,
            Notification.read_at.is_(None),
        ).limit(1)
    )
    if existing is None:
        db.add(Notification(user_id=user_id, title=title, body=body))


def notify_low_attendance(db: Session, student_ids: list[int], subject: Subject) -> int:
    """Create alerts for students below 85% in a subject and notify HOD/advisors."""
    if not student_ids:
        return 0

    rows = db.execute(
        select(
            Student,
            func.count(Attendance.id).label("total"),
            func.sum(cast(Attendance.present, Integer)).label("present"),
        )
        .join(Attendance, Attendance.student_id == Student.id)
        .where(
            Attendance.subject_id == subject.id,
            Student.id.in_(student_ids),
            Student.is_active.is_(True),
        )
        .group_by(Student.id)
    ).all()

    flagged: list[tuple[Student, float]] = []
    for student, total, present in rows:
        if total:
            pct = round(float(present or 0) / float(total) * 100, 1)
            if pct < 85.0:
                flagged.append((student, pct))

    if not flagged:
        return 0

    faculty_users = db.scalars(
        select(User).where(User.role.in_(["hod", "advisor"]), User.is_active.is_(True))
    ).all()

    created = 0
    for student, pct in flagged:
        if student.user_id is not None:
            _add_unique_notification(
                db,
                student.user_id,
                f"Attendance below 85% in {subject.code}",
                f"Your attendance in {subject.name} ({subject.code}) is {pct}%.",
            )
            created += 1
        for staff in faculty_users[:3]:
            _add_unique_notification(
                db,
                staff.id,
                f"Low attendance alert: {student.usn}",
                f"{student.full_name} is at {pct}% attendance in {subject.name} ({subject.code}).",
            )
            created += 1

    return created


def notify_high_risk_students(db: Session, students: list[Student]) -> int:
    """Create notifications when any student is classified as High Risk."""
    if not students:
        return 0

    faculty_users = db.scalars(
        select(User).where(User.role.in_(["hod", "advisor"]), User.is_active.is_(True))
    ).all()

    created = 0
    for student in students:
        risk = compute_risk(student, db)
        if risk["risk_level"] != "High Risk":
            continue
        if student.user_id is not None:
            _add_unique_notification(
                db,
                student.user_id,
                "Academic risk alert",
                f"Your current status is High Risk ({', '.join(risk['factors'])}).",
            )
            created += 1
        for staff in faculty_users[:3]:
            _add_unique_notification(
                db,
                staff.id,
                f"High risk alert: {student.usn}",
                f"{student.full_name} classified High Risk (score {risk['risk_score']}).",
            )
            created += 1
    return created
