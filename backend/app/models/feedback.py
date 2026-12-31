from sqlalchemy import BigInteger, Column, String, DateTime, ForeignKey, Float, Uuid
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base


class Feedback(Base):
    __tablename__ = "feedback"

    id         = Column(BigInteger, primary_key=True)
    user_id    = Column(Uuid,    ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False)
    message    = Column(String,  nullable=False)
    rating     = Column(Float,   nullable=True)   # 1-5 stars, optional
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    user = relationship("Profile", back_populates="feedbacks")
