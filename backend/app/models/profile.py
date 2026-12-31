from sqlalchemy import Column, String, DateTime, Uuid
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base


class Profile(Base):
    """App data of a Supabase user. Rows are created by a database trigger on auth.users."""
    __tablename__ = "profiles"

    id         = Column(Uuid,   primary_key=True)
    username   = Column(String, nullable=False)
    role       = Column(String, nullable=False)   # "user" or "admin"
    avatar_url = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"

    # Relationships
    sessions  = relationship("Session",  back_populates="user")
    feedbacks = relationship("Feedback", back_populates="user")
