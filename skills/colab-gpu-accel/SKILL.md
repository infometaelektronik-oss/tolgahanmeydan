---
name: colab-gpu-accel
description: Google Colab NVIDIA GPU hardware acceleration (NVENC/NVDEC/CUDA/FFmpeg) bridge for TG NexoRA TV. Keeps Google Cloud primary for DB, API, M3U, Live TV, and failover while dispatching optional batch GPU jobs to an external Colab worker.
---

# TG NexoRA TV — Google Colab NVIDIA GPU Hardware Acceleration Skill

Use this skill when working on hardware-accelerated video transcoding, GPU capability detection, or Colab worker orchestration in TG NexoRA TV.

## 1. Non-Negotiable Architecture Rules
1. **Google Cloud Remains Primary**: `server.ts`, the database (`data/database.json` & Cloud SQL PostgreSQL), M3U ingestion, Live TV proxy, and backup failover chains ALWAYS stay on Google Cloud.
2. **Colab Is Strictly an Optional External Batch GPU Worker**: `scripts/colab_gpu_worker.py` + `src/lib/colab-gpu.server.ts` must NEVER replace the primary broadcast server and must NEVER auto-route Live TV channels through Colab.
3. **Resilient Degradation**: If the Colab runtime times out, sleeps, disconnects, or boots without a GPU (free-tier CPU session), TG NexoRA TV Live TV, VOD, API, and user workflows must continue operating with zero interruption.

## 2. Real Hardware Verification & Zero Silent CPU Fallback
- Every capability check (`POST /api/admin/gpu/test`) MUST verify:
  1. HTTP tunnel reachability & Bearer token auth (`GET /health`)
  2. Real NVIDIA driver & GPU (`nvidia-smi --query-gpu=name,memory.total,driver_version`)
  3. FFmpeg hardware encoders (`h264_nvenc`, `hevc_nvenc`) and decoders (`h264_cuvid`, `hevc_cuvid`)
  4. A real 1-second NVENC hardware encode smoke test (`POST /verify-gpu`)
- **NEVER silently fall back to `libx264` CPU encoding** when NVENC is unavailable. Software fallback may ONLY execute if `allowSoftwareFallback: true` is explicitly passed by the operator.
- **Preserve Natural Video Integrity**: Always keep `preserveSourceResolution: true` by default — do NOT inject automatic upscaling, sharpening filters, or artificial color/AI enhancement filters unless explicitly requested.

## 3. Typed GPU Error Codes
All control-plane (`src/lib/colab-gpu.server.ts`) and worker (`scripts/colab_gpu_worker.py`) errors map deterministically to these 10 codes:
- `GPU_NOT_FOUND`
- `NVIDIA_DRIVER_MISSING`
- `NVENC_UNSUPPORTED`
- `NVDEC_UNSUPPORTED`
- `FFMPEG_GPU_UNSUPPORTED`
- `COLAB_SESSION_EXPIRED`
- `CLOUD_DISCONNECTED`
- `JOB_TIMEOUT`
- `MEDIA_UNREADABLE`
- `OUTPUT_VERIFICATION_FAILED`

## 4. Security Boundaries
- `colab_gpu_config`, `colab_gpu_bridge_token`, `colab_gpu_last_report`, and `colab_gpu_jobs` are registered in `SENSITIVE_SETTING_KEYS` so secrets never leak to public/bootstrap endpoints.
- All `/api/admin/gpu/*` routes are protected by `requireAdminMiddleware`.
- Both `workerUrl` and `sourceUrl` undergo SSRF validation (`validatePublicHttpUrl`) before any outbound HTTP call.
- Worker requests authenticate with Bearer token (`Authorization: Bearer <token>`) and enforce bounded timeouts (`timeoutSec` clamped `15..600`).
- Batch jobs are idempotent by `jobId`.

## 5. Key Files & Endpoints
- Control plane: `src/lib/colab-gpu.server.ts`
- Colab Python worker: `scripts/colab_gpu_worker.py`
- Admin UI panel: `src/components/tg/admin/GpuCenterPanel.tsx` (mounted as `"gpu"` tab in `src/components/tg/AdminSources.tsx`)
- Admin API routes in `server.ts`:
  - `GET /api/admin/gpu/status`
  - `POST /api/admin/gpu/config`
  - `POST /api/admin/gpu/token/rotate`
  - `POST /api/admin/gpu/token/revoke`
  - `POST /api/admin/gpu/test`
  - `POST /api/admin/gpu/jobs`
  - `GET /api/admin/gpu/script`
