"""Load clearly labeled synthetic UI demo students and subjects into PostgreSQL."""
import json
from pathlib import Path

from sqlalchemy import select

from app.db.session import SessionLocal
from app.models import Student, StudentSubject, Subject, Teacher


def main() -> None:
    fixture = json.loads(Path(__file__).parents[1].joinpath("app/fixtures/demo_data.json").read_text(encoding="utf-8"))
    if not fixture.get("notice", "").startswith("Synthetic demo records"):
        raise RuntimeError("Demo data notice is missing; refusing to load unmarked fixture data")
    db = SessionLocal()
    try:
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
        subjects = db.scalars(select(Subject).where(Subject.code.in_(demo_subject_codes))).all()
        for item in fixture["students"]:
            student = db.scalar(select(Student).where(Student.usn == item["usn"]))
            if student is None:
                student = Student(**item)
                db.add(student)
                db.flush()
            for subject in subjects:
                mapping = db.scalar(select(StudentSubject.id).where(
                    StudentSubject.student_id == student.id,
                    StudentSubject.subject_id == subject.id,
                ))
                if mapping is None:
                    db.add(StudentSubject(student_id=student.id, subject_id=subject.id, academic_year="2026-2027"))
        db.commit()
        print(f"Loaded {len(fixture['students'])} synthetic students and {len(fixture['subjects'])} demo subjects.")
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    main()
