"""Load clearly labeled synthetic UI demo students, subjects, users, attendance, marks, and notifications into PostgreSQL."""
from datetime import date, timedelta
from decimal import Decimal
import json
from pathlib import Path

from sqlalchemy import func, select

from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models import Attendance, InternalMark, Notification, Student, StudentSubject, Subject, Teacher, User


DEMO_USERS = [
    ("hod@edutrack.demo.invalid", "DemoPass123!", "hod"),
    ("advisor@edutrack.demo.invalid", "DemoPass123!", "advisor"),
    ("teacher@edutrack.demo.invalid", "DemoPass123!", "teacher"),
    ("ananya.rao@student.edu", "DemoPass123!", "student"),
]


def main() -> None:
    fixture = json.loads(Path(__file__).parents[1].joinpath("app/fixtures/demo_data.json").read_text(encoding="utf-8"))
    if not fixture.get("notice", "").startswith("Synthetic demo records"):
        raise RuntimeError("Demo data notice is missing; refusing to load unmarked fixture data")

    db = SessionLocal()
    try:
        # 1. Subjects and Teachers
        for item in fixture["subjects"]:
            teacher_email = item["teacher"].lower().replace(" ", ".").replace("dr.", "").replace("prof.", "")
            teacher_email = ".".join(part for part in teacher_email.split(".") if part) + "@faculty.demo.invalid"
            teacher = db.scalar(select(Teacher).where(Teacher.email == teacher_email))
            if teacher is None:
                teacher = Teacher(full_name=item["teacher"], email=teacher_email)
                db.add(teacher)
                db.flush()
            subject = db.scalar(select(Subject).where(Subject.code == item["code"]))
            if subject is None:
                subject = Subject(code=item["code"], name=item["name"], semester=item["semester"], teacher_id=teacher.id)
                db.add(subject)
                db.flush()

        demo_subject_codes = [item["code"] for item in fixture["subjects"]]
        subjects = db.scalars(select(Subject).where(Subject.code.in_(demo_subject_codes)).order_by(Subject.code)).all()

        # 2. Students and StudentSubject enrollments
        students: list[Student] = []
        for item in fixture["students"]:
            student = db.scalar(select(Student).where(Student.usn == item["usn"]))
            if student is None:
                student = Student(**item)
                db.add(student)
                db.flush()
            students.append(student)
            for subject in subjects:
                mapping = db.scalar(
                    select(StudentSubject.id).where(
                        StudentSubject.student_id == student.id,
                        StudentSubject.subject_id == subject.id,
                    )
                )
                if mapping is None:
                    db.add(StudentSubject(student_id=student.id, subject_id=subject.id, academic_year="2026-2027"))

        # 3. Demo User accounts (idempotent)
        users_by_email: dict[str, User] = {}
        for email, password, role in DEMO_USERS:
            user = db.scalar(select(User).where(User.email == email))
            if user is None:
                user = User(email=email, password_hash=hash_password(password), role=role)
                db.add(user)
                db.flush()
            users_by_email[email] = user

        ananya = db.scalar(select(Student).where(Student.usn == "4AD23CS002"))
        if ananya is not None and ananya.user_id is None:
            ananya.user_id = users_by_email["ananya.rao@student.edu"].id

        # 4. Demo Attendance (only when attendance table is empty)
        att_count = db.scalar(select(func.count(Attendance.id))) or 0
        if att_count == 0 and students and subjects:
            base_date = date(2026, 11, 10)
            att_rows: list[Attendance] = []
            for s_idx, student in enumerate(students):
                # Deterministic rates matching a mix of Low/Medium/High risk students
                for subj_idx, subject in enumerate(subjects):
                    for day_idx in range(10):
                        session_date = base_date + timedelta(days=day_idx)
                        # Students whose index % 11 == 0 or % 17 == 0 get lower attendance
                        if s_idx % 17 == 0:
                            present = day_idx < 7  # 70%
                        elif s_idx % 7 == 0:
                            present = day_idx < 8  # 80%
                        else:
                            present = not (day_idx == 9 and (s_idx + subj_idx) % 5 == 0)
                        att_rows.append(
                            Attendance(
                                student_id=student.id,
                                subject_id=subject.id,
                                session_date=session_date,
                                present=present,
                                source="seed",
                            )
                        )
            db.add_all(att_rows)

        # 5. Demo Internal Marks (only when internal_marks table is empty)
        marks_count = db.scalar(select(func.count(InternalMark.id))) or 0
        if marks_count == 0 and students and subjects:
            mark_rows: list[InternalMark] = []
            assessments = ["IA 1", "IA 2", "IA 3"]
            for s_idx, student in enumerate(students):
                for subj_idx, subject in enumerate(subjects):
                    for a_idx, assessment in enumerate(assessments):
                        if s_idx % 17 == 0:
                            score = 11 + ((s_idx + subj_idx + a_idx) % 4)   # ~40%
                        elif s_idx % 7 == 0:
                            score = 15 + ((s_idx + subj_idx + a_idx) % 5)   # ~56%
                        else:
                            score = 19 + ((s_idx * 3 + subj_idx * 2 + a_idx) % 11)  # 63%–96%
                        mark_rows.append(
                            InternalMark(
                                student_id=student.id,
                                subject_id=subject.id,
                                assessment_name=assessment,
                                marks_obtained=Decimal(str(min(score, 30))),
                                max_marks=Decimal("30"),
                            )
                        )
            db.add_all(mark_rows)

        # 6. Demo Notifications (only when notifications table is empty)
        notif_count = db.scalar(select(func.count(Notification.id))) or 0
        if notif_count == 0:
            hod_user = users_by_email["hod@edutrack.demo.invalid"]
            student_user = users_by_email["ananya.rao@student.edu"]
            db.add_all([
                Notification(
                    user_id=hod_user.id,
                    title="Attendance below 85%",
                    body="Multiple students are below the 85% attendance threshold across Semester 5 subjects.",
                ),
                Notification(
                    user_id=hod_user.id,
                    title="Internal marks seeded",
                    body="IA 1, IA 2, and IA 3 synthetic scores are loaded for Semester 5 analytics.",
                ),
                Notification(
                    user_id=student_user.id,
                    title="Semester 5 marks published",
                    body="Your internal assessment marks for CS501–CS505 are available in your dashboard.",
                ),
            ])

        db.commit()
        print(
            f"Loaded {len(fixture['students'])} synthetic students, {len(fixture['subjects'])} demo subjects, "
            f"and {len(DEMO_USERS)} demo accounts."
        )
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    main()
