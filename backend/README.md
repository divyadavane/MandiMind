# MandiMind v2.0 Backend (ADK + FastAPI + SSE + HITL)

## Architecture
- **Supervisor (`gemini-2.5-pro`)** orchestrates:
  1. **Validator**: Image quality check (`Pillow` edge variance) + Cloud Speech-to-Text v2 (`Chirp mr-IN`) + CIB&RC / prompt-injection guardrails.
  2. **`ParallelAgent` (`Agronomy` + `Mandi`)** writing into `session.state`:
     - `Agronomy`: Weather MCP (2s timeout + fallback), ICAR RAG citations, Gemini Vision diagnosis, `before_tool_callback` & `after_model_callback` (<80% confidence withholds dosage & triggers KVK escalation).
     - `Mandi`: Mandi Prices MCP (3s timeout -> 7-day rolling median from `price_cache`), Maps Distance Matrix (2s timeout -> 1.3x straight-line fallback).
  3. **`SequentialAgent` (`Subsidy Executor`)**:
     - Schemes MCP + deterministic PDF filler (`ReportLab` + `pypdf` embedding leaf photo) -> GCS + `pdf_sha256` persisted in Firestore.
     - HITL `LongRunning` pause on `request_approval`, resumed via `POST /v1/approvals/{id}` (`Idempotency-Key`, 15-min expiry, `pdf_sha256` check, immutable audit log).
  4. **Cloud TTS (`mr-IN`)**: ~60-word Marathi script -> short-lived signed GCS URL.

## Cloud Run Deployment (`min-instances=1`)
To avoid cold-start latency on live SSE streams and keep in-flight HITL `LongRunning` sessions warm on a single instance (or use Redis/Firestore pub-sub for multi-instance):
```bash
gcloud run deploy mandimind-backend \
  --source ./backend \
  --region asia-south1 \
  --min-instances 1 \
  --max-instances 5 \
  --concurrency 80 \
  --timeout 960 \
  --cpu 2 \
  --memory 1Gi \
  --set-env-vars "GCP_PROJECT_ID=$GCP_PROJECT_ID,GCS_BUCKET_NAME=$GCS_BUCKET_NAME,AUTH_REQUIRED=true,FIREBASE_APP_CHECK_ENFORCE=true"
```
> **Note**: `--timeout 960` (> 900s) ensures the SSE stream stays open through the 15-minute HITL approval window, and `--min-instances 1` eliminates cold starts during demos and prevents premature container eviction while a `LongRunning` approval is pending.

## Local Development & Tests
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
pytest -v
```
