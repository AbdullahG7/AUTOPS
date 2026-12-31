from pydantic import BaseModel, Field
from datetime import datetime
from typing import Optional
from uuid import UUID


# ── User response ──────────────────────────────────────────────────────────
class UserResponse(BaseModel):
    id:          UUID
    username:    str
    role:        str
    avatar_url:  Optional[str]
    created_at:  datetime

    class Config:
        from_attributes = True


# ── Feedback ───────────────────────────────────────────────────────────────
class FeedbackRequest(BaseModel):
    message: str  = Field(..., min_length=1, max_length=1000)
    rating:  Optional[float] = Field(None, ge=1, le=5)


class FeedbackResponse(BaseModel):
    id:         int
    message:    str
    rating:     Optional[float]
    created_at: datetime

    class Config:
        from_attributes = True
