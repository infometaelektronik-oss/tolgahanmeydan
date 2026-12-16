#!/usr/bin/env bash
set -euo pipefail

# TG NexoRA TV — Tek Komutluk Cloud Run Dağıtım Betiği
# Mevcut Cloud Run ortam değişkenlerini korur, Startup CPU Boost + 7 vCPU / 16Gi uygular.

SERVICE_NAME="${1:-tgdizifilm}"
REGION="${2:-europe-west2}"
PROJECT_ID="${GOOGLE_CLOUD_PROJECT:-$(gcloud config get-value project 2>/dev/null || true)}"

if [[ -z "${PROJECT_ID}" ]]; then
  echo "Hata: GOOGLE_CLOUD_PROJECT tanımlı değil. 'gcloud config set project PROJE_ID' çalıştırın." >&2
  exit 1
fi

echo "[TG NexoRA TV] Proje=${PROJECT_ID} Servis=${SERVICE_NAME} Bölge=${REGION}"
gcloud builds submit \
  --project="${PROJECT_ID}" \
  --config=cloudbuild.yaml \
  --substitutions="_SERVICE_NAME=${SERVICE_NAME},_REGION=${REGION}" \
  .
