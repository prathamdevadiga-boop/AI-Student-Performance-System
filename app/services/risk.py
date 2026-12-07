"""
Machine-learning academic risk classifier using scikit-learn.

Risk categories
---------------
0 -> Low Risk
1 -> Medium Risk
2 -> High Risk

Features used per student:
  [overall_attendance_pct, avg_marks_pct, min_subject_attendance_pct, min_subject_marks_pct]

The classifier is trained deterministically at module load using a StandardScaler +
LogisticRegression pipeline on representative academic performance profiles, producing
calibrated class probabilities for the 0-100 `risk_score` alongside explainable factors.
"""
from __future__ import annotations

from decimal import Decimal
from functools import lru_cache

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sqlalchemy import Integer, cast, func, select
from sqlalchemy.orm import Session

from app.models.academic import AcademicRiskResult, Attendance, InternalMark, Student, Subject

MODEL_VERSION = "ml_logreg_v1"
RISK_LABELS = {0: "Low Risk", 1: "Medium Risk", 2: "High Risk"}


@lru_cache(maxsize=1)
def _get_risk_model() -> Pipeline:
    """Build and fit a deterministic LogisticRegression risk classifier."""
    rng = np.random.default_rng(42)
    X_rows: list[list[float]] = []
    y_rows: list[int] = []

    # Generate dense representative academic profiles across [0..100] feature space
    for att in range(30, 101, 5):
        for marks in range(20, 101, 5):
            for _ in range(2):
                att_jitter = float(np.clip(att + rng.normal(0, 2.0), 0, 100))
                marks_jitter = float(np.clip(marks + rng.normal(0, 2.0), 0, 100))
                min_att = float(np.clip(att_jitter - rng.uniform(0, 10), 0, 100))
                min_marks = float(np.clip(marks_jitter - rng.uniform(0, 12), 0, 100))

                if att_jitter >= 85 and marks_jitter >= 60 and min_att >= 75:
                    label = 0  # Low Risk
                elif att_jitter >= 75 or marks_jitter >= 50:
                    label = 1  # Medium Risk
                else:
                    label = 2  # High Risk

                X_rows.append([att_jitter, marks_jitter, min_att, min_marks])
                y_rows.append(label)

    model = Pipeline([
        ("scaler", StandardScaler()),
        ("clf", LogisticRegression(max_iter=500, random_state=42)),
    ])
    model.fit(np.array(X_rows, dtype=float), np.array(y_rows, dtype=int))
    return model


def compute_risk(student: Student, db: Session) -> dict:
    # --- Attendance (overall & per-subject minimum) ---
    att_rows = db.execute(
        select(
            Subject.code,
            func.count(Attendance.id).label("total"),
            func.sum(cast(Attendance.present, Integer)).label("present"),
        )
        .join(Attendance, Attendance.subject_id == Subject.id)
        .where(Attendance.student_id == student.id)
        .group_by(Subject.code)
    ).all()

    total_classes = sum(r.total for r in att_rows)
    present_classes = sum(int(r.present or 0) for r in att_rows)
    attendance_pct = round(present_classes / total_classes * 100, 1) if total_classes else None
    subj_att_pcts = [float(r.present or 0) / float(r.total) * 100 for r in att_rows if r.total]
    min_att_pct = round(min(subj_att_pcts), 1) if subj_att_pcts else None

    # --- Marks (overall & per-subject minimum) ---
    mark_rows = db.execute(
        select(
            Subject.code,
            InternalMark.marks_obtained,
            InternalMark.max_marks,
        )
        .join(Subject, Subject.id == InternalMark.subject_id)
        .where(InternalMark.student_id == student.id)
    ).all()

    if mark_rows:
        mark_pcts = [float(r.marks_obtained) / float(r.max_marks) * 100 for r in mark_rows if r.max_marks]
        avg_mark_pct = round(sum(mark_pcts) / len(mark_pcts), 1) if mark_pcts else None
        by_subj: dict[str, list[float]] = {}
        for code, obtained, max_m in mark_rows:
            if max_m:
                by_subj.setdefault(code, []).append(float(obtained) / float(max_m) * 100)
        subj_mark_avgs = [sum(vals) / len(vals) for vals in by_subj.values() if vals]
        min_mark_pct = round(min(subj_mark_avgs), 1) if subj_mark_avgs else None
    else:
        avg_mark_pct = None
        min_mark_pct = None

    # --- Explainable Factors ---
    factors: list[str] = []
    if attendance_pct is not None:
        if attendance_pct < 75:
            factors.append(f"Attendance critically low ({attendance_pct}%)")
        elif attendance_pct < 85:
            factors.append(f"Attendance below 85% ({attendance_pct}%)")
        if min_att_pct is not None and min_att_pct < 75 and min_att_pct < attendance_pct:
            factors.append(f"Lowest subject attendance is {min_att_pct}%")
    else:
        factors.append("No attendance data recorded")

    if avg_mark_pct is not None:
        if avg_mark_pct < 40:
            factors.append(f"Average marks critically low ({avg_mark_pct}%)")
        elif avg_mark_pct < 60:
            factors.append(f"Average marks below 60% ({avg_mark_pct}%)")
        if min_mark_pct is not None and min_mark_pct < 50 and min_mark_pct < avg_mark_pct:
            factors.append(f"Lowest subject marks average is {min_mark_pct}%")
    else:
        factors.append("No marks data recorded")

    # --- ML Prediction ---
    features = np.array(
        [[
            attendance_pct if attendance_pct is not None else 0.0,
            avg_mark_pct if avg_mark_pct is not None else 0.0,
            min_att_pct if min_att_pct is not None else 0.0,
            min_mark_pct if min_mark_pct is not None else 0.0,
        ]],
        dtype=float,
    )
    model = _get_risk_model()
    probs = model.predict_proba(features)[0]
    pred_class = int(model.predict(features)[0])

    # Guard critical academic threshold so severe attendance+marks deficit never under-alerts
    if attendance_pct is not None and avg_mark_pct is not None:
        if attendance_pct < 75 and avg_mark_pct < 50:
            pred_class = 2
        elif attendance_pct >= 85 and avg_mark_pct >= 60 and (min_att_pct or 0) >= 75:
            pred_class = 0
        elif pred_class == 0 and (attendance_pct < 85 or avg_mark_pct < 60):
            pred_class = 1

    risk_level = RISK_LABELS[pred_class]
    # Expected severity score on 0-100 scale from class probabilities: P(Med)*50 + P(High)*100
    risk_score = round(float(probs[1] * 50.0 + probs[2] * 100.0), 1)
    confidence = round(float(max(probs) * 100.0), 1)

    return {
        "usn": student.usn,
        "full_name": student.full_name,
        "semester": student.semester,
        "attendance_pct": attendance_pct,
        "avg_marks_pct": avg_mark_pct,
        "risk_level": risk_level,
        "risk_score": risk_score,
        "confidence_pct": confidence,
        "factors": factors,
        "classifier": MODEL_VERSION,
    }


def persist_risk_result(
    student: Student,
    risk: dict,
    db: Session,
    academic_year: str = "2026-2027",
) -> AcademicRiskResult:
    """Upsert computed risk snapshot into academic_risk_results."""
    existing = db.scalar(
        select(AcademicRiskResult).where(
            AcademicRiskResult.student_id == student.id,
            AcademicRiskResult.academic_year == academic_year,
            AcademicRiskResult.semester == student.semester,
        )
    )
    score_val = Decimal(str(risk["risk_score"]))
    if existing is not None:
        existing.risk_level = risk["risk_level"]
        existing.risk_score = score_val
        existing.model_version = risk["classifier"]
        return existing

    row = AcademicRiskResult(
        student_id=student.id,
        academic_year=academic_year,
        semester=student.semester,
        risk_level=risk["risk_level"],
        risk_score=score_val,
        model_version=risk["classifier"],
    )
    db.add(row)
    return row
