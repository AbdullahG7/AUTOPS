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
- **FastAPI backend** with Supabase — Postgres for sessions, detections, profiles and logs, private Storage buckets for the images
- **React frontend** — mobile-first, dark/light mode, responsive down to 340px
- **Mobile image editor** — react-easy-crop with pinch/zoom, brightness/contrast/saturation, rotation, and re-detection on save
- **Detection history** — search, filter by severity, sort, view annotated results with confidence bars
- **User authentication** — Supabase Auth: email and password, password reset
- **Role-based access** — regular users see their own sessions only; admin sees everything
- **Admin dashboard** — live stats, model metrics with training curves, user list, activity logs, feedback inbox
- **Playground (admin)** — run one photo through V3.0.8.4.226, V2.8.4.226 and V2.8.0.196 side by side, see below
- **Lab (admin)** — run a model on a labelled test set and compare runs, see below
- **Activity logging** — every API call logged with user, action, path, status, IP, duration
- **Feedback system** — star-rated user feedback, visible in admin dashboard

### Playground
Open `/playground` as an admin and choose one photo.

- Each model runs once with its app settings (see "Use in app" below) and returns every box from confidence 0.05.
- Each model has its own six class sliders. They start at its app thresholds and filter the stored boxes in the browser, so no model runs again.
- A model with cascade bands has a switch for the specialist cascade. For every box in a cascade band you see the crop, the specialist's p, and if the box was kept or rejected.
- With the starting settings you see the same boxes as in normal detection with that model.
- Nothing is saved: no session and no photo.

Download the three models in the Admin Dashboard and give each of them app settings first.

### Lab
Open `/lab` as an admin.

1. **Register a dataset** with its role: **val** (for tuning) or **test** (for testing; nothing is ever tuned on it). Pick the photo folder and its labels from the folder list (a COCO `.json` file, or the `.yaml` file of a YOLO-seg dataset). Every photo is checked and its SHA-256 is saved. A broken or missing photo is refused, and so is a photo that the labels do not list (for YOLO: one without a `.txt` file). Classes must have the names of the six classes above. A COCO file without any masks gives a **box-only** dataset. A listed photo without any label counts as an undamaged car.
2. **Start a run**: one model version with your settings (image size, NMS IoU, max boxes per photo, test-time augmentation, fp16, match IoU). Runs work in the background, one at a time. The role of the dataset decides the kind of run:
   - **Tune run** (val set): it finds the threshold with the best F1 for each class, and, if you tick it, the best cascade bands for glass and lamp (the specialists check every glass and lamp box from score 0.05). Its numbers are val numbers, not a test result.
   - **Test run** (test set): it tests class thresholds and cascade bands that you type, or the tuned settings of a tune or split run of the same model. It then uses the same detection settings, and it is refused if any of its photos (same SHA-256) was used for tuning.
   - **Split run** (any dataset): the photos are split at random (a share and a seed you choose) before anything is tuned. It tunes on one part and reports numbers only for the other part. The photos it tuned on are saved in the run, so a later test run can't use its settings on them.
3. **Read the run**: box and mask AP, TP/FP/FN per class, a chart over all thresholds, and where the numbers come from (file hashes, settings, versions, git commit). Next to the COCO counts, an **overlap rule** table shows how much of the error is only box style: a box is right if most of it lies on labels of its class, a label is found if most of it lies under boxes of its class, and a box mostly under a higher-scored box of its class is a duplicate (wrong). The share is a page setting (default 0.5); masks are compared, boxes on a box-only dataset. COCO AP stays the number to compare with other work.
4. **Look at the errors**: click a class, an FP or an FN. You see false positives, missed objects and confusions as picture tiles, with labels in blue and boxes of the model in orange. Every tile says why it is an error. Filter by class, reason, size and confidence, and click a tile for the full photo.
5. **Use in app**: on a finished run, this button makes the app and the playground run that model with the run's settings: the thresholds (and cascade bands) it measured its numbers at, and its detection settings (image size, NMS IoU, max boxes, TTA, fp16, keep p). The thresholds hold only with those. A model without app settings does not run, and the Admin Dashboard can't switch to it. The run can't be deleted while the app uses it.
6. **Compare 2 to 4 test or split runs** measured on the same photos (the same test set, and the same split or none). Tune runs are not compared. Every run gets the threshold that gives the same number of false positives. The 95% intervals show if the test set is large enough to tell the runs apart.

Each model also has its own page (`/lab/models/V3.0.8.4.226`): architecture, training settings and curves from the model file, its lab runs, your notes, and the Hugging Face link.

**For a thesis or a report:**

- **Copy LaTeX** under a table gives a `tabular` with `\hline`, a caption, and no extra package. Numbers are rounded once, from the stored value, so they are the same as on the page. The full stored values are in the `%` comments, with the run number.
- **Save PNG** under a chart gives an image 2880 pixels wide, with a white background and the legend. It does not depend on the theme or the size of your window. Under the full photo of an error, it gives the photo in its original size, with the labels and boxes that are switched on.
- **Copy caption** gives a short text for under the figure.
- A model name has its run number only when two runs in the table have the same name.
- Check the license of a dataset before you print its photos.

Good to know:

- The training numbers of a model (Ultralytics mAP on the val set of the training) and the COCO AP of a run are different metrics. Never compare the two.
- Training numbers belong to the epoch that is saved in `best.pt`. Ultralytics chooses it by box and mask together.
- `V2.8.0.196` continued from an earlier training, at image size 1024 and without mosaic. The newer two models started from pretrained weights at 736 with mosaic, so this is not a clean comparison of architectures.
- AP comes from Ultralytics `val` and pycocotools (confidence from 0.001, batch 4), so it matches the table above: 62.7 / 57.9 for V3.0.8.4.226 on CarDD test. Detection in the app uses a stricter NMS IoU (0.45), so its AP would be a bit lower.
- A box-only test set has box numbers only. The masks of the model are ignored, and mask AP is empty.
- A run also has three extra box numbers, to compare test sets with different classes: the 4-class mean (crack, dent, glass, scratch), the 3-class mean (without dent), and class-agnostic AP (all labels and boxes are one class "damage"). Classes without labels are left out of a mean.
- On undamaged cars every box is a false alarm. The run page shows how many of these photos get a box, and for which class. A test set with only undamaged cars has no AP.
- A set is `val` or `test`. Best thresholds are shown only for `val` sets, because nothing is tuned on a test set.
- AP for small objects is not stable on CarDD test. Glass and tire have one small object each, so one box can change it by 13 points.
- The error counts are always the FP and FN of the run. A confusion (right place, wrong class) is one false positive and one missed object.
- The raw predictions are saved in `LAB_DIR/runs/{id}/predictions.json.gz`. Photos are linked into `LAB_DIR`, not copied, so `LAB_DIR` must be on the same drive as the photos.
- A run needs about 4 GB of GPU memory. Detection still works during a run, but it is slower.
- If the backend stops during a run, the run is marked as failed. Start it again.

---

## System Architecture

```
┌─────────────────────────────────────────────────────┐
│                    React Frontend                    │
│  Detect · History · Playground · Lab · Admin        │
└────────────────────┬────────────────────────────────┘
                     │ HTTP + Supabase access token (Bearer)
┌────────────────────▼────────────────────────────────┐
│                   FastAPI Backend                    │
│  Detection · Sessions · Playground · Lab · Admin     │
├──────────────┬──────────────────────────────────────┤
│  Supabase    │  YOLO26s-seg + ResNet18              │
│  Auth        │  (Hugging Face:                      │
│  Postgres    │   abdullahg7/AUTOPS-yolo_models)     │
│  Storage     │                                      │
└──────────────┴──────────────────────────────────────┘
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Detection | YOLO26s-seg (Ultralytics) |
| Re-identification | ResNet18 (cosine similarity) |
| Evaluation | Ultralytics val + pycocotools |
| Model Hosting | HuggingFace Hub |
| Backend | FastAPI + SQLAlchemy |
| Database, Auth, Storage | Supabase |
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
│   │   │   ├── profile.py       # Username + role of each Supabase user
│   │   │   ├── detection.py     # Sessions + detections
│   │   │   ├── feedback.py      # User feedback
│   │   │   ├── lab.py           # Test sets, evaluation runs, model notes
│   │   │   └── log.py           # Activity logs
│   │   ├── schemas/             # Pydantic schemas
│   │   ├── routes/              # API endpoints
│   │   │   ├── auth.py          # Own profile + feedback
│   │   │   ├── detection.py     # Damage detection
│   │   │   ├── sessions.py      # Session management
│   │   │   ├── playground.py    # One photo, three models (admin)
│   │   │   ├── lab.py           # Test sets, runs, errors, comparison, models (admin)
│   │   │   └── admin.py         # Admin dashboard
│   │   ├── services/
│   │   │   ├── yolo_service.py  # Inference pipeline
│   │   │   ├── test_set_service.py  # Checks and registers a test set
│   │   │   ├── eval_service.py  # Executes evaluation runs
│   │   │   ├── metrics_service.py   # AP, TP/FP/FN, comparison
│   │   │   ├── error_service.py     # Errors of a run, with reasons and pictures
│   │   │   ├── model_service.py     # What a model file says about its training
│   │   │   ├── auth_service.py  # Checks Supabase access tokens
│   │   │   └── storage_service.py  # Images in Supabase Storage
│   │   ├── middleware/
│   │   │   └── logging_middleware.py
│   │   └── data/
│   │       ├── results_v1.csv   # V1.8.0.196 training metrics
│   │       ├── results_v2.csv   # V2.8.0.196 training metrics
│   │       ├── results_V2.8.4.226.csv
│   │       └── results_V3.0.8.4.226.csv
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
│   │   │   ├── ModelPanel.jsx   # One model in the playground
│   │   │   ├── LineChart.jsx    # Charts of the lab
│   │   │   ├── DataTable.jsx    # Tables of the lab, with Copy LaTeX
│   │   │   ├── FigureButtons.jsx # Save PNG and Copy caption
│   │   │   ├── CopyButton.jsx
│   │   │   ├── ErrorTile.jsx    # One error
│   │   │   ├── PhotoDrawing.jsx # Labels and boxes on a photo
│   │   │   ├── PhotoView.jsx    # Full photo of an error
│   │   │   ├── UploadZone.jsx
│   │   │   ├── ImageEditor.jsx
│   │   │   └── FeedbackButton.jsx
│   │   ├── pages/
│   │   │   ├── Home.jsx
│   │   │   ├── History.jsx
│   │   │   ├── Playground.jsx
│   │   │   ├── Lab.jsx          # Runs, new run, test sets
│   │   │   ├── RunPage.jsx      # One run
│   │   │   ├── ErrorsPage.jsx   # Errors of one run
│   │   │   ├── ModelPage.jsx    # One model version
│   │   │   ├── ComparePage.jsx  # 2 to 4 runs
│   │   │   ├── LoginPage.jsx
│   │   │   ├── ResetPassword.jsx
│   │   │   └── AdminDashboard.jsx
│   │   ├── damageClasses.js     # Class names and colors for the playground and the lab
│   │   ├── lab.css              # Styles of the lab pages
│   │   ├── labFormat.js         # Number formats of the lab pages
│   │   ├── latex.js             # A table as LaTeX
│   │   ├── figure.js            # A drawing as a PNG file
│   │   ├── errorReasons.js      # Words for the kinds and reasons of errors
│   │   └── services/
│   │       ├── api.js           # Backend calls
│   │       └── supabase.js      # Supabase client (login)
│   └── package.json
├── supabase/
│   └── migrations/              # The database schema (the only place it is defined)
├── docs/
│   └── AUTOPS_API_postman_collection.json
└── README.md
```

---

## Setup

### Prerequisites

- Python 3.10+
- Node.js 18+
- A Supabase project
- NVIDIA GPU (recommended)

### Supabase

1. Run the files in `supabase/migrations/` in order, in the SQL Editor.
2. Give the backend role a password: `alter role autops_backend with password '...';`
3. In **Authentication → URL Configuration**, set the site URL to `http://localhost:5173` and add the redirect URL `http://localhost:5173/**`.
4. Sign up in the app, then make yourself admin:
   `update public.profiles set role = 'admin' where id = (select id from auth.users where email = 'you@example.com');`

### Backend

```bash
conda create -n autops-train python=3.10
conda activate autops-train

# Install PyTorch with CUDA first (same versions as requirements.txt)
pip install torch==2.5.1 torchvision==0.20.1 --index-url https://download.pytorch.org/whl/cu121

cd backend
pip install -r requirements.txt

cp .env.example .env
# Edit .env: DATABASE_URL (Session pooler string), SUPABASE_URL, SUPABASE_SECRET_KEY, LAB_DIR

python -m uvicorn app.main:app --port 8000
```

### Frontend

```bash
cd frontend
cp .env.example .env    # Edit: Supabase URL and publishable key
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

`backend/.env` (never commit it: the secret key gives full access)

```env
# Database
# Session pooler string (port 5432), with the backend role as user
DATABASE_URL=postgresql://autops_backend.your-project-ref:password@your-pooler-host:5432/postgres

# Supabase (the secret key stays in this file only)
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_SECRET_KEY=sb_secret_...

# YOLO Model
HF_REPO_ID=abdullahg7/AUTOPS-yolo_models
MODEL_VERSION=V3.0.8.4.226/best.pt
MODEL_CACHE_DIR=./weights
DEVICE=0

# Lab: test sets and raw predictions of evaluation runs (same drive as your photos)
LAB_DIR=../../runs/lab
```

`frontend/.env` (these values are public)

```env
VITE_API_URL=http://localhost:8000
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

---

## API

Full Postman collection: [`docs/AUTOPS_API_postman_collection.json`](docs/AUTOPS_API_postman_collection.json). Every `/api` request needs a Supabase access token. Key endpoints:

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/auth/me` | Own profile |
| POST | `/api/detect/` | Detect damage |
| POST | `/api/playground` | One photo through three models (admin, saves nothing) |
| GET, POST | `/api/lab/test-sets` | List or register test sets (admin) |
| GET, POST | `/api/lab/runs` | List or start evaluation runs (admin) |
| GET | `/api/lab/runs/{id}` | One run with its metrics (admin) |
| GET | `/api/lab/runs/{id}/errors` | Errors of a run as picture tiles (admin) |
| GET | `/api/lab/runs/{id}/photos/{image_id}` | One photo with all labels and boxes (admin) |
| GET | `/api/lab/app-settings` | The settings the app runs each model with (admin) |
| PUT | `/api/lab/app-settings/from-run/{id}` | Use in app: copy a finished run's settings (admin) |
| GET | `/api/lab/compare` | 2 to 4 runs at the same number of false positives (admin) |
| GET | `/api/lab/models` | All model versions (admin) |
| GET | `/api/lab/models/{name}` | One model: training, runs, notes (admin) |
| PUT | `/api/lab/models/{name}/notes` | Save the notes of a model (admin) |
| GET | `/api/sessions/` | List sessions |
| GET | `/api/sessions/{id}` | One session, with signed image URLs |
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