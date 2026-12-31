from sqlalchemy import BigInteger, Column, Integer, String, DateTime, ForeignKey, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base


class Session(Base):
    __tablename__ = "sessions"

    id               = Column(BigInteger, primary_key=True)
    user_id          = Column(Uuid,    ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False)
    name             = Column(String,  nullable=False)
    model_version    = Column(String,  nullable=False)
    total_instances  = Column(Integer, default=0, nullable=False)
    overall_severity = Column(String,  nullable=True)
    created_at       = Column(DateTime(timezone=True), server_default=func.now())
    updated_at       = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    user       = relationship("Profile",   back_populates="sessions")
    detections = relationship("Detection", back_populates="session", order_by="Detection.id",
                              cascade="all, delete-orphan", passive_deletes=True)


class Detection(Base):
    __tablename__ = "detections"

    id               = Column(BigInteger, primary_key=True)
    session_id       = Column(BigInteger, ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False)
    image_filename   = Column(String,  nullable=False)
    photo_path       = Column(String,  nullable=False)   # path in the "photos" bucket
    annotated_path   = Column(String,  nullable=True)    # path in the "annotated" bucket
    results          = Column(JSONB,   nullable=False, default=list)
    total_instances  = Column(Integer, default=0, nullable=False)
    model_version    = Column(String,  nullable=False)
    verified         = Column(Integer, default=1, nullable=False)
    vehicle_type     = Column(String,  nullable=True)
    overall_severity = Column(String,  nullable=True)
    created_at       = Column(DateTime(timezone=True), server_default=func.now())

    session = relationship("Session", back_populates="detections")
