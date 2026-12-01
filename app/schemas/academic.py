from datetime import date
from typing import Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class StudentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    usn: str
    full_name: str
    email: str
    semester: int
    is_active: bool


class SubjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    code: str
    name: str
    semester: int


class StudentCreate(BaseModel):
    usn: str = Field(min_length=3, max_length=32, pattern=r"^[A-Za-z0-9-]+$")
    full_name: str = Field(min_length=2, max_length=160)
    email: EmailStr
    semester: int = Field(ge=1, le=12)


class StudentUpdate(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    email: Optional[EmailStr] = None
    semester: Optional[int] = Field(default=None, ge=1, le=12)
    is_active: Optional[bool] = None


class SubjectCreate(BaseModel):
    code: str = Field(min_length=1, max_length=20)
    name: str = Field(min_length=2, max_length=160)
    semester: int = Field(ge=1, le=12)


class AttendanceEntry(BaseModel):
    usn: str = Field(min_length=3, max_length=32)
    present: bool


class AttendanceBatch(BaseModel):
    subject_code: str = Field(min_length=1, max_length=20)
    session_date: date
    records: list[AttendanceEntry] = Field(min_length=1, max_length=500)

