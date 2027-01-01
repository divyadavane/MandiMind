#!/usr/bin/env bash
# MandiMind v2.0 — GCP & Firebase Provisioning Script (Tasks #3-#5)
# Fill in the placeholder env vars before executing. Never commit real secrets.
set -euo pipefail

: "${GCP_PROJECT_ID:?Set GCP_PROJECT_ID}"
: "${GCP_REGION:=asia-south1}"
: "${GCS_BUCKET_NAME:=${GCP_PROJECT_ID}-mandimind-media}"
: "${FIREBASE_PROJECT_ID:=${GCP_PROJECT_ID}}"
: "${FRONTEND_ORIGINS:=http://localhost:5173,https://${FIREBASE_PROJECT_ID}.web.app,https://${FIREBASE_PROJECT_ID}.firebaseapp.com}"

echo "=== 1. Set active GCP project & enable required APIs ==="
gcloud config set project "${GCP_PROJECT_ID}"
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  aiplatform.googleapis.com \
  speech.googleapis.com \
  texttospeech.googleapis.com \
  storage.googleapis.com \
  firestore.googleapis.com \
  firebase.googleapis.com \
  firebaseappcheck.googleapis.com \
  identitytoolkit.googleapis.com \
  cloudscheduler.googleapis.com

echo "=== 2. Create Firestore database (Native mode in asia-south1) ==="
gcloud firestore databases create \
  --location="${GCP_REGION}" \
  --type=firestore-native || echo "Firestore database already exists."

echo "=== 3. Create GCS bucket & apply CORS for PUT signed uploads ==="
gcloud storage buckets create "gs://${GCS_BUCKET_NAME}" \
  --location="${GCP_REGION}" \
  --uniform-bucket-level-access || echo "Bucket already exists."
gcloud storage buckets update "gs://${GCS_BUCKET_NAME}" \
  --cors-file=deploy/cors.json

echo "=== 4. Provision Cloud Run service account permissions ==="
PROJECT_NUMBER="$(gcloud projects describe "${GCP_PROJECT_ID}" --format='value(projectNumber)')"
CR_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
for ROLE in \
  roles/storage.objectAdmin \
  roles/datastore.user \
  roles/speech.client \
  roles/aiplatform.user \
  roles/iam.serviceAccountTokenCreator; do
  gcloud projects add-iam-policy-binding "${GCP_PROJECT_ID}" \
    --member="serviceAccount:${CR_SA}" \
    --role="${ROLE}" >/dev/null
done

echo "=== 5. Deploy Backend to Cloud Run (min-instances=1, timeout=960) ==="
gcloud run deploy mandimind-backend \
  --source ./backend \
  --region "${GCP_REGION}" \
  --allow-unauthenticated \
  --min-instances 1 \
  --max-instances 5 \
  --concurrency 80 \
  --timeout 960 \
  --cpu 2 \
  --memory 1Gi \
  --set-env-vars "APP_ENV=production,GCP_PROJECT_ID=${GCP_PROJECT_ID},GCP_LOCATION=${GCP_REGION},GCS_BUCKET_NAME=${GCS_BUCKET_NAME},FIREBASE_PROJECT_ID=${FIREBASE_PROJECT_ID},AUTH_REQUIRED=true,FIREBASE_APP_CHECK_ENFORCE=true,ALLOW_TEST_STUBS=false,ALLOWED_ORIGINS=${FRONTEND_ORIGINS}"

echo "=== 6. Firebase Auth + App Check + Hosting steps ==="
echo "Run interactively once to configure Firebase:"
echo "  firebase login"
echo "  firebase use ${FIREBASE_PROJECT_ID}"
echo "  # Enable Google Sign-In in Firebase Console -> Authentication -> Sign-in method"
echo "  # Register Web App + reCAPTCHA v3/Enterprise in Firebase Console -> App Check"
echo "  # Deploy frontend hosting: cd frontend && npm run build && firebase deploy --only hosting"
