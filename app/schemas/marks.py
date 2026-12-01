from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field, model_validator


class MarkCreate(BaseModel):
    usn: str = Field(min_length=3, max_length=32)
    subject_code: str = Field(min_length=1, max_length=20)
    assessment_name: str = Field(min_length=1, max_length=80)
    marks_obtained: Decimal = Field(ge=0)
    max_marks: Decimal = Field(gt=0)

    @model_validator(mode="after")
    def validate_marks_bounds(self):
        self.usn = self.usn.strip().upper()
        self.subject_code = self.subject_code.strip().upper()
        self.assessment_name = self.assessment_name.strip()
        if self.marks_obtained > self.max_marks:
            raise ValueError("marks_obtained cannot exceed max_marks")
        return self


class MarkOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    student_id: int
    subject_id: int
    usn: str | None = None
    student_name: str | None = None
    subject_code: str | None = None
    subject_name: str | None = None
    assessment_name: str
    marks_obtained: Decimal
    max_marks: Decimal
