"""
Authentication endpoints:
  POST /api/v1/auth/register   – create a new user (HOD only after first user)
  POST /api/v1/auth/login      – return JWT access token
  GET  /api/v1/auth/me         – return current user profile
"""
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.deps import get_current_user, require_hod
from app.core.security import create_access_token, hash_password, verify_password
from app.db.session import get_db
from app.models.academic import AdvisorAccess, User
from app.schemas.auth import Token, UserCreate, UserOut

router = APIRouter(tags=["auth"])


class AdvisorAccessPayload(BaseModel):
    enabled: bool


@router.post("/auth/login", response_model=Token)
def login(
    form: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    user = db.scalar(select(User).where(User.email == form.username, User.is_active.is_(True)))
    if user is None or not verify_password(form.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    token = create_access_token({"sub": str(user.id), "role": user.role})
    return {"access_token": token, "token_type": "bearer", "role": user.role}


@router.post("/auth/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def register(
    payload: UserCreate,
    db: Session = Depends(get_db),
):
    """
    Open registration is allowed only when no users exist yet (bootstrap HOD).
    After that, only an authenticated HOD may create accounts.
    """
    existing_count = db.scalar(select(User.id).limit(1))
    if existing_count is not None:
        # Require HOD authentication for subsequent registrations
        # (enforced by the caller using the protected variant below)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Use POST /api/v1/auth/register-user (HOD only) after initial setup.",
        )
    user = User(
        email=payload.email,
        password_hash=hash_password(payload.password),
        role=payload.role,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Email already registered")
    db.refresh(user)
    return user


@router.post("/auth/register-user", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def register_user(
    payload: UserCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_hod),
):
    """HOD-only: create any new user account."""
    user = User(
        email=payload.email,
        password_hash=hash_password(payload.password),
        role=payload.role,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Email already registered")
    db.refresh(user)
    return user


@router.get("/auth/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_user)):
    return current_user


@router.get("/auth/users", response_model=list[UserOut])
def list_users(
    db: Session = Depends(get_db),
    _: User = Depends(require_hod),
):
    return db.scalars(select(User).order_by(User.id)).all()


@router.get("/settings/advisor-access")
def get_advisor_access(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    record = db.scalar(
        select(AdvisorAccess).where(AdvisorAccess.class_key == "department").limit(1)
    )
    return {"enabled": True if record is None else bool(record.is_active)}


@router.put("/settings/advisor-access")
def set_advisor_access(
    payload: AdvisorAccessPayload,
    db: Session = Depends(get_db),
    hod: User = Depends(require_hod),
):
    advisors = db.scalars(select(User).where(User.role == "advisor")).all()
    if not advisors:
        # Store department-level preference anchored on HOD user when no advisor exists yet
        target_ids = [hod.id]
    else:
        target_ids = [a.id for a in advisors]

    for advisor_id in target_ids:
        existing = db.scalar(
            select(AdvisorAccess).where(
                AdvisorAccess.advisor_user_id == advisor_id,
                AdvisorAccess.class_key == "department",
            )
        )
        if existing is not None:
            existing.is_active = payload.enabled
            existing.granted_by_user_id = hod.id
        else:
            db.add(
                AdvisorAccess(
                    advisor_user_id=advisor_id,
                    granted_by_user_id=hod.id,
                    class_key="department",
                    is_active=payload.enabled,
                )
            )
    db.commit()
    return {"enabled": payload.enabled}
