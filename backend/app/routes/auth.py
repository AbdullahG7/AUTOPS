"""
routes_auth.py
--------------
  GET  /api/auth/me         — profile of the logged-in user
  POST /api/auth/feedback   — submit feedback

Supabase Auth handles sign-up, login, Google login and password reset.
"""

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session as DBSession

from app.database import get_db
from app.models.feedback import Feedback
from app.models.profile import Profile
from app.schemas.auth import FeedbackRequest, FeedbackResponse, UserResponse
from app.services.auth_service import get_current_user

router = APIRouter(prefix="/api/auth", tags=["Auth"])


# ── GET /api/auth/me ───────────────────────────────────────────────────────
@router.get("/me", response_model=UserResponse)
def get_me(current_user: Profile = Depends(get_current_user)):
    return current_user


# ── POST /api/auth/feedback ────────────────────────────────────────────────
@router.post("/feedback", response_model=FeedbackResponse, status_code=status.HTTP_201_CREATED)
def submit_feedback(
    body:         FeedbackRequest,
    db:           DBSession = Depends(get_db),
    current_user: Profile   = Depends(get_current_user),
):
    feedback = Feedback(
        user_id = current_user.id,
        message = body.message,
        rating  = body.rating,
    )
    db.add(feedback)
    db.commit()
    db.refresh(feedback)
    return feedback
