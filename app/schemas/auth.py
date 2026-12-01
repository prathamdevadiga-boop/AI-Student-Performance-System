from pydantic import BaseModel, ConfigDict, EmailStr, Field


VALID_ROLES = {"hod", "advisor", "teacher", "student"}


class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    role: str = Field(default="student")

    def model_post_init(self, __context):
        if self.role not in VALID_ROLES:
            from pydantic import ValidationError
            raise ValueError(f"role must be one of {VALID_ROLES}")


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str
    role: str
    is_active: bool


class Token(BaseModel):
    access_token: str
    token_type: str
    role: str
