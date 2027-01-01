# MandiMind v2.0 — GCP & Firebase Deployment Guide (#3–#5)

## 1. Enable APIs & Speech/TTS/Firestore/GCS
Run [gcp_firebase_setup.sh](file:///c:/Users/prath/MandiMind/deploy/gcp_firebase_setup.sh) or execute step-by-step:

```bash
export GCP_PROJECT_ID="your-gcp-project-id"
export GCP_REGION="asia-south1"
export GCS_BUCKET_NAME="${GCP_PROJECT_ID}-mandimind-media"

gcloud config set project "$GCP_PROJECT_ID"
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  aiplatform.googleapis.com \
  speech.googleapis.com \
  texttospeech.googleapis.com \
  storage.googleapis.com \
  firestore.googleapis.com \
  firebase.googleapis.com \
  firebaseappcheck.googleapis.com \
  identitytoolkit.googleapis.com \
  cloudscheduler.googleapis.com
```

## 2. Speech-to-Text v2 (`mr-IN` Chirp) & Text-to-Speech
- Speech-to-Text v2 uses the global Chirp recognizer (`projects/$GCP_PROJECT_ID/locations/global/recognizers/_`) with `language_codes=["mr-IN"]` and `model="chirp_2"`.
- Text-to-Speech uses `mr-IN-Wavenet-A` (and `Edge TTS` fallback locally).

## 3. Firestore & GCS Bucket CORS (for PUT Signed Uploads)
Update `deploy/cors.json` with your exact Firebase Hosting / custom domain origin, then run:
```bash
gcloud firestore databases create --location="$GCP_REGION" --type=firestore-native
gcloud storage buckets create "gs://$GCS_BUCKET_NAME" --location="$GCP_REGION" --uniform-bucket-level-access
gcloud storage buckets update "gs://$GCS_BUCKET_NAME" --cors-file=deploy/cors.json
```
> The Cloud Run service account needs `roles/iam.serviceAccountTokenCreator` (`signBlob`) in addition to `roles/storage.objectAdmin` to generate GCS V4 signed PUT/GET URLs.

## 4. Firebase Auth + App Check
1. `firebase login && firebase use "$GCP_PROJECT_ID"`
2. Enable **Google Sign-In** in Firebase Console → **Authentication → Sign-in method**.
3. Register your Web App in **Firebase Console → App Check** with **reCAPTCHA v3** (or Enterprise) and set `VITE_FIREBASE_APPCHECK_SITE_KEY` in `frontend/.env`.
4. Copy Web SDK keys into `frontend/.env` from `frontend/.env.example`.

## 5. Cloud Run Deploy (`--min-instances 1 --timeout 960`)
```bash
gcloud run deploy mandimind-backend \
  --source ./backend \
  --region asia-south1 \
  --allow-unauthenticated \
  --min-instances 1 \
  --max-instances 5 \
  --concurrency 80 \
  --timeout 960 \
  --cpu 2 \
  --memory 1Gi \
  --set-env-vars "APP_ENV=production,GCP_PROJECT_ID=$GCP_PROJECT_ID,GCP_LOCATION=asia-south1,GCS_BUCKET_NAME=$GCS_BUCKET_NAME,FIREBASE_PROJECT_ID=$GCP_PROJECT_ID,AUTH_REQUIRED=true,FIREBASE_APP_CHECK_ENFORCE=true,ALLOW_TEST_STUBS=false,ALLOWED_ORIGINS=https://$GCP_PROJECT_ID.web.app" \
  --set-secrets "GOOGLE_API_KEY=mandimind-gemini-key:latest,GOOGLE_WEATHER_API_KEY=mandimind-weather-key:latest,FARM_WATCH_CRON_SECRET=mandimind-cron-secret:latest"
```
