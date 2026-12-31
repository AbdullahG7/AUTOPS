<div align="center">

# AUTOPS
### Automated Car Damage Detection & Segmentation System

[![Model](https://img.shields.io/badge/🤗_Model-abdullahg7/AUTOPS--yolo__models-yellow)](https://huggingface.co/abdullahg7/AUTOPS-yolo_models)
[![License](https://img.shields.io/badge/License-AGPL--3.0-blue)](https://www.gnu.org/licenses/agpl-3.0)
[![Python](https://img.shields.io/badge/Python-3.10-blue)](https://python.org)
[![YOLO](https://img.shields.io/badge/YOLOv8s--seg_%7C_YOLO26s--seg-Ultralytics-darkblue)](https://github.com/ultralytics/ultralytics)

A production-ready, full-stack computer vision system for automated car damage detection and instance segmentation.
Fine-tuned on the **CarDD** benchmark dataset. Our best model (YOLO26s-seg) **beats the paper's best model, DCN+ ResNet-101, on COCO box and mask AP**, with only 10.4M parameters.

</div>

---

## Results

All numbers are **COCO AP** (IoU 0.50–0.95) on the official CarDD test set (374 images, 785 instances), computed with pycocotools — the same metric as the CarDD paper.
Full details, per-class tables and size breakdowns are in the [model card](https://huggingface.co/abdullahg7/AUTOPS-yolo_models).

| Model | Used in | Params | Box AP | Mask AP |
|---|---|---|---|---|
| DCN+ ResNet-101 (CarDD paper's best) | — | — | 60.6 | 57.0 |
| **YOLO26s-seg** — `V3.0.8.4.226` | **This app** (default) | 10.4M | **62.7** | **57.9** |
| YOLO11s-seg — `V2.8.4.226` | Selectable in Admin | 10.1M | 59.8 | 54.6 |
| YOLOv8s-seg — `V2.8.0.196` | Selectable in Admin | 11.8M | 58.3 | 55.5 |

### Per-Class Mask AP

| Class | DCN+ ResNet-101 | V3.0.8.4.226 (app) | V2.8.0.196 |
|---|---|---|---|
| Dent | **40.5** | 38.5 | 34.9 |
| Scratch | **34.3** | 31.1 | 30.0 |
| Crack | 16.6 | 19.3 | **20.5** |
| Glass Shatter | 89.6 | **93.6** | 87.9 |
| Lamp Broken | 70.8 | **77.2** | 73.0 |
| Tire Flat | **90.0** | 88.0 | 86.8 |

> The app loads `V3.0.8.4.226` by default (Ultralytics 8.4.226). Admins can switch to any model in the HF repo from the Admin Dashboard.
> Dent, scratch and crack remain the hardest classes for every model, including DCN+.

---

## What This Is

AUTOPS is not just an inference wrapper. It is a complete, production-ready system built around the detection model:

### Detection Pipeline
- **Instance segmentation** with pixel-level masks (not just bounding boxes)
- **Car re-identification** — ResNet18 cosine similarity detects when multiple uploaded images belong to the same vehicle (fraud/mismatch detection)
- **Severity scoring** — each detection is scored Minor / Moderate / Severe based on confidence, area coverage, and damage class weight
- **Multi-angle aggregation** — upload multiple photos of the same car, get one unified damage report

### Full-Stack Application
- **FastAPI backend** with PostgreSQL — sessions, detections, users, logs all persisted
- **React frontend** — mobile-first, dark/light mode, responsive down to 340px
- **Mobile image editor** — react-easy-crop with pinch/zoom, brightness/contrast/saturation, rotation, and re-detection on save
- **Detection history** — search, filter by severity, sort, view annotated results with confidence bars
- **User authentication** — username/password + Google OAuth2, JWT with httpOnly refresh cookies
- **Role-based access** — regular users see their own sessions only; admin sees everything
- **Admin dashboard** — live stats, model metrics with training curves, user management, activity logs, feedback inbox
- **Activity logging** — every API call logged with user, action, path, status, IP, duration
- **Feedback system** — star-rated user feedback, visible in admin dashboard

---

## System Architecture

```
┌─────────────────────────────────────────────────────┐
│                    React Frontend                    │
│  Detect · History · Admin Dashboard · Image Editor  │
└────────────────────┬────────────────────────────────┘
                     │ HTTP + httpOnly cookies
┌────────────────────▼────────────────────────────────┐
│                   FastAPI Backend                    │
│  Auth · Detection · Sessions · Admin · Middleware    │
├──────────────┬──────────────────────────────────────┤
│  PostgreSQL  │  YOLOv8s-seg + ResNet18               │
│  (sessions,  │  (HuggingFace: abdullahg7/AUTOPS-yolo_models)│
│  users, logs)│                                       │
└──────────────┴──────────────────────────────────────┘
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Detection | YOLOv8s-seg (Ultralytics) |
| Re-identification | ResNet18 (cosine similarity) |
| Model Hosting | HuggingFace Hub |
| Backend | FastAPI + SQLAlchemy + PostgreSQL |
| Auth | JWT + bcrypt + Google OAuth2 |
| Frontend | React + Vite |
| Image Editor | react-easy-crop |

---

## Project Structure

```
autops/
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── database.py
│   │   ├── models/              # SQLAlchemy models
│   │   │   ├── user.py          # Users + roles
│   │   │   ├── detection.py     # Sessions + detections
│   │   │   ├── feedback.py      # User feedback
│   │   │   └── log.py           # Activity logs
│   │   ├── schemas/             # Pydantic schemas
│   │   ├── routes/              # API endpoints
│   │   │   ├── auth.py          # Auth + Google OAuth
│   │   │   ├── detection.py     # Damage detection
│   │   │   ├── sessions.py      # Session management
│   │   │   └── admin.py         # Admin dashboard
│   │   ├── services/
│   │   │   ├── yolo_service.py  # Inference pipeline
│   │   │   └── auth_service.py  # JWT + bcrypt
│   │   ├── middleware/
│   │   │   └── logging_middleware.py
│   │   └── data/
│   │       ├── results_v1.csv   # V1.8.0.196 training metrics
│   │       ├── results_v2.csv   # V2.8.0.196 training metrics
│   │       ├── results_V2.8.4.226.csv
│   │       └── results_V3.0.8.4.226.csv
│   ├── uploads/                 # Raw images per session
│   ├── weights/                 # Cached model weights
│   ├── requirements.txt
│   └── .env
├── frontend/
│   ├── src/
│   │   ├── context/
│   │   │   ├── AuthContext.jsx
│   │   │   └── ThemeContext.jsx
│   │   ├── components/
│   │   │   ├── Navbar.jsx
│   │   │   ├── ProtectedRoute.jsx
│   │   │   ├── UploadZone.jsx
│   │   │   ├── ImageEditor.jsx
│   │   │   └── FeedbackButton.jsx
│   │   ├── pages/
│   │   │   ├── Home.jsx
│   │   │   ├── History.jsx
│   │   │   ├── LoginPage.jsx
│   │   │   ├── AuthCallback.jsx
│   │   │   └── AdminDashboard.jsx
│   │   └── services/api.js
│   └── package.json
├── docs/
│   └── AUTOPS_API_postman_collection.json
└── README.md
```

---

## Setup

### Prerequisites

- Python 3.10+
- Node.js 18+
- PostgreSQL
- NVIDIA GPU (recommended)

### Backend

```bash
conda create -n cardd python=3.10
conda activate cardd

# Install PyTorch with CUDA first (same versions as requirements.txt)
pip install torch==2.5.1 torchvision==0.20.1 --index-url https://download.pytorch.org/whl/cu121

cd backend
pip install -r requirements.txt

cp .env.example .env
# Edit .env: DATABASE_URL (local PostgreSQL), secrets, admin account

# Tables are created automatically on first start
uvicorn app.main:app --reload --port 8000
```

### Frontend

```bash
cd frontend
cp .env.example .env    # VITE_API_URL=http://localhost:8000
npm install
npm run dev
```

| Service | URL |
|---|---|
| Frontend | http://localhost:5173 |
| Backend | http://localhost:8000 |
| API Docs | http://localhost:8000/docs |

---

## Environment Variables

```env
# Database
DATABASE_URL=postgresql://user:password@localhost:5432/autops

# Model
HF_REPO_ID=abdullahg7/AUTOPS-yolo_models
MODEL_VERSION=V3.0.8.4.226/best.pt
MODEL_CACHE_DIR=./weights
UPLOADS_DIR=./uploads
CONF_THRESHOLD=0.20
IOU_THRESHOLD=0.45
IMG_SIZE=1024
DEVICE=0

# Auth
SECRET_KEY=your_secret_key_min_32_chars
REFRESH_SECRET_KEY=your_refresh_secret_key
ACCESS_TOKEN_EXPIRE_MINUTES=15
REFRESH_TOKEN_EXPIRE_DAYS=7

# Admin (auto-created on startup)
ADMIN_EMAIL=admin@autops.com
ADMIN_USERNAME=admin
ADMIN_PASSWORD=your_admin_password

# Google OAuth (optional)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:8000/api/auth/google/callback
FRONTEND_URL=http://localhost:5173
```

---

## API

Full Postman collection: [`docs/AUTOPS_API_postman_collection.json`](docs/AUTOPS_API_postman_collection.json). Key endpoints:

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/register` | Register |
| POST | `/api/auth/login` | Login |
| GET | `/api/auth/google` | Google OAuth |
| POST | `/api/detect/` | Detect damage |
| GET | `/api/sessions/` | List sessions |
| GET | `/api/sessions/{id}/images/{det_id}/raw` | Raw image |
| POST | `/api/sessions/{id}/images/{det_id}/redetect` | Re-detect after edit |
| GET | `/api/admin/stats` | Dashboard stats |
| GET | `/api/admin/model` | Model metrics |
| PATCH | `/api/admin/model` | Switch model version |

---

## Dataset

**CarDD** — Car Damage Detection Dataset  
Wang et al., IEEE Transactions on Intelligent Transportation Systems, 2023

- 4,000 high-resolution images
- 9,000+ annotated instances
- 6 damage categories
- Annotations follow real insurance claim standards (Ping An Insurance)

> Dataset requires license agreement: [cardd-ustc.github.io](https://cardd-ustc.github.io)

---

## Model Weights

Hosted on HuggingFace: [abdullahg7/AUTOPS-yolo_models](https://huggingface.co/abdullahg7/AUTOPS-yolo_models). The training scripts and dataset config also live there.

```python
from huggingface_hub import hf_hub_download

path = hf_hub_download(
    repo_id  = "abdullahg7/AUTOPS-yolo_models",
    filename = "V3.0.8.4.226/best.pt"
)
```

---

## License

**AGPL-3.0** — in compliance with the YOLOv8 framework license by Ultralytics.

> Dataset images are subject to Flickr and Shutterstock licensing terms.