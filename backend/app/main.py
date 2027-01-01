from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routes.detection import router as detection_router
from app.routes.sessions  import router as sessions_router
from app.routes.auth      import router as auth_router
from app.routes.admin     import router as admin_router
from app.routes.playground import router as playground_router
from app.routes.lab       import router as lab_router
from app.middleware.logging_middleware import ActivityLogMiddleware
from app.services.eval_service import fail_interrupted_runs
from app.services.yolo_service import load_model

# ── App ────────────────────────────────────────────────────────────────────
app = FastAPI(
    title       = "AUTOPS — Car Damage Detection API",
    description = "Vision-based car damage detection using YOLOv8",
    version     = "2.0.0",
)

# ── CORS ───────────────────────────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins     = ["http://localhost:3000", "http://localhost:5173"],
    allow_methods     = ["*"],
    allow_headers     = ["*"],
)

# ── Activity logging middleware ────────────────────────────────────────────
app.add_middleware(ActivityLogMiddleware)

# ── Routers ────────────────────────────────────────────────────────────────
app.include_router(auth_router)
app.include_router(detection_router)
app.include_router(sessions_router)
app.include_router(admin_router)
app.include_router(playground_router)
app.include_router(lab_router)

# ── Startup ────────────────────────────────────────────────────────────────
@app.on_event("startup")
async def startup_event():
    print("🚀 Starting AUTOPS API...")
    print("📥 Loading YOLOv8 model...")
    load_model()
    fail_interrupted_runs()
    print("✅ API Ready!")


# ── Health ─────────────────────────────────────────────────────────────────
@app.get("/health")
def health_check():
    return {"status": "healthy", "version": "2.0.0"}