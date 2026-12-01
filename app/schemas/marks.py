from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field


class MarkCreate(BaseModel):
    usn: str = Field(min_length=3, max_length=32)
    subject_code: str = Field(min_length=1, max_length=20)
    assessment_name: str = Field(min_length=1, max_length=80)
    marks_obtained: Decimal = Field(ge=0)
    max_marks: Decimal = Field(gt=0)


class MarkOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    student_id: int
    subject_id: int
    assessment_name: str
    marks_obtained: Decimal
    max_marks: Decimal
