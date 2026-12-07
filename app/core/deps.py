"""
FastAPI dependency functions for authentication and authorization.
"""
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

import jwt

from app.core.security import decode_access_token
from app.db.session import get_db
from app.models.academic import AdvisorAccess, User

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login")


def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> User:
    credentials_exc = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = decode_access_token(token)
        raw_sub = payload.get("sub")
        if raw_sub is None:
            raise credentials_exc
        user_id = int(raw_sub)
    except (jwt.PyJWTError, TypeError, ValueError):
        raise credentials_exc

    user = db.scalar(select(User).where(User.id == user_id, User.is_active.is_(True)))
    if user is None:
        raise credentials_exc
    return user


# ---------------------------------------------------------------------------
# Role guards — raise 403 if the caller does not have the required role
# ---------------------------------------------------------------------------

def _require_roles(*roles: str):
    def checker(
        current_user: User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ) -> User:
        if current_user.role not in roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{current_user.role}' is not permitted for this action.",
            )
        if current_user.role == "advisor":
            access = db.scalar(
                select(AdvisorAccess).where(
                    AdvisorAccess.advisor_user_id == current_user.id,
                    AdvisorAccess.class_key == "department",
                )
            )
            if access is None:
                access = db.scalar(
                    select(AdvisorAccess).where(AdvisorAccess.class_key == "department").limit(1)
                )
            if access is not None and not access.is_active:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Class Advisor access is currently disabled by HOD.",
                )
        return current_user
    return checker


require_hod = _require_roles("hod")
require_hod_or_advisor = _require_roles("hod", "advisor")
require_hod_or_advisor_or_teacher = _require_roles("hod", "advisor", "teacher")
require_any_role = _require_roles("hod", "advisor", "teacher", "student")
