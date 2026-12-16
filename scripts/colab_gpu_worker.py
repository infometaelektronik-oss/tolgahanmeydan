# ==============================================================================
# TG NEXORA TV — GOOGLE COLAB NVIDIA GPU HARDWARE ACCELERATION WORKER
# Optional external batch hardware processor (NVENC / NVDEC / CUDA / FFmpeg).
# NEVER replaces Google Cloud Live TV servers, M3U ingestion, or database.
# Strictly refuses silent CPU (libx264) fallback when NVENC is unavailable.
# ==============================================================================
# Google Colab'da tek hücrede çalıştırmak için:
#   !pip install -q fastapi uvicorn
#   !python -u colab_gpu_worker.py
# Otomatik Cloudflare Quick Tunnel başlatır ve canlı logları /logs ucuna aktarır.
# ==============================================================================

from collections import deque
from datetime import datetime, timezone
import json
import os
import re
import secrets
import shutil
import stat
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from typing import Optional

from fastapi import FastAPI, Header, HTTPException, Query
from pydantic import BaseModel
import uvicorn

try:
    sys.stdout.reconfigure(line_buffering=True)
    sys.stderr.reconfigure(line_buffering=True)
except Exception:
    pass

app = FastAPI(title="TG NexoRA TV Colab GPU Worker", version="1.2.0")

BRIDGE_TOKEN = (
    os.environ.get("TG_GPU_BRIDGE_TOKEN", "").strip()
    or os.environ.get("TG_COLAB_BRIDGE_TOKEN", "").strip()
)
if not BRIDGE_TOKEN:
    BRIDGE_TOKEN = secrets.token_urlsafe(24)

PANEL_CALLBACK_URL = os.environ.get("TG_PANEL_CALLBACK_URL", "").strip()
AUTO_TUNNEL = os.environ.get("TG_AUTO_TUNNEL", "1").strip().lower() not in ("0", "false", "no")
WORKER_PORT = int(os.environ.get("PORT", "8787"))
WORKER_STARTED_AT = datetime.now(timezone.utc).isoformat()

LOG_LOCK = threading.Lock()
LOG_BUFFER: deque[dict] = deque(maxlen=350)
STATE_LOCK = threading.Lock()
CURRENT_TUNNEL_URL: Optional[str] = None
TUNNEL_STATUS: str = "initializing"
LAST_HANDSHAKE_RESULT: Optional[str] = None


def log_event(message: str, level: str = "INFO") -> None:
    ts = datetime.now(timezone.utc).strftime("%H:%M:%S")
    entry = {
        "ts": datetime.now(timezone.utc).isoformat(),
        "time": ts,
        "level": level.upper(),
        "message": str(message),
    }
    with LOG_LOCK:
        LOG_BUFFER.append(entry)
    print(f"[{ts}] [{level.upper()}] {message}", flush=True)


def require_bearer(authorization: Optional[str]) -> None:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Eksik Bearer yetki anahtarı")
    token = authorization[7:].strip()
    if not secrets.compare_digest(token, BRIDGE_TOKEN):
        raise HTTPException(status_code=403, detail="Geçersiz Bearer yetki anahtarı")


def probe_hardware() -> dict:
    driver_ok = False
    gpu_detected = False
    gpu_name = None
    vram_total_mb = None
    driver_version = None
    cuda_version = None

    if shutil.which("nvidia-smi"):
        try:
            out = subprocess.check_output(
                [
                    "nvidia-smi",
                    "--query-gpu=name,memory.total,driver_version",
                    "--format=csv,noheader,nounits",
                ],
                stderr=subprocess.STDOUT,
                timeout=8,
                text=True,
            ).strip()
            if out:
                first = out.splitlines()[0]
                parts = [p.strip() for p in first.split(",")]
                driver_ok = True
                gpu_detected = True
                gpu_name = parts[0] if len(parts) > 0 else "NVIDIA GPU"
                if len(parts) > 1 and parts[1].isdigit():
                    vram_total_mb = int(parts[1])
                driver_version = parts[2] if len(parts) > 2 else None
        except Exception:
            driver_ok = False

        try:
            full_smi = subprocess.check_output(["nvidia-smi"], stderr=subprocess.STDOUT, timeout=6, text=True)
            if "CUDA Version:" in full_smi:
                cuda_version = full_smi.split("CUDA Version:")[1].strip().split()[0]
        except Exception:
            pass

    ffmpeg_bin = shutil.which("ffmpeg")
    ffmpeg_version = None
    nvenc_h264 = False
    nvenc_hevc = False
    nvdec_h264 = False
    nvdec_hevc = False

    if ffmpeg_bin:
        try:
            ver_out = subprocess.check_output([ffmpeg_bin, "-version"], timeout=5, text=True)
            ffmpeg_version = ver_out.splitlines()[0].strip() if ver_out else "ffmpeg"
        except Exception:
            pass
        try:
            enc_out = subprocess.check_output([ffmpeg_bin, "-hide_banner", "-encoders"], timeout=6, text=True)
            nvenc_h264 = "h264_nvenc" in enc_out
            nvenc_hevc = "hevc_nvenc" in enc_out
        except Exception:
            pass
        try:
            dec_out = subprocess.check_output([ffmpeg_bin, "-hide_banner", "-decoders"], timeout=6, text=True)
            nvdec_h264 = "h264_cuvid" in dec_out
            nvdec_hevc = "hevc_cuvid" in dec_out
        except Exception:
            pass

    ffmpeg_gpu_supported = bool(ffmpeg_bin and (nvenc_h264 or nvenc_hevc))
    return {
        "driverOk": driver_ok,
        "gpuDetected": gpu_detected,
        "gpuName": gpu_name,
        "vramTotalMb": vram_total_mb,
        "driverVersion": driver_version,
        "cudaVersion": cuda_version,
        "nvencH264": nvenc_h264,
        "nvencHevc": nvenc_hevc,
        "nvdecH264": nvdec_h264,
        "nvdecHevc": nvdec_hevc,
        "ffmpegGpuSupported": ffmpeg_gpu_supported,
        "ffmpegVersion": ffmpeg_version,
    }


def run_real_nvenc_smoke_test(codec: str = "h264_nvenc") -> tuple[bool, Optional[str], Optional[str]]:
    if codec not in ("h264_nvenc", "hevc_nvenc"):
        codec = "h264_nvenc"
    log_event(f"1 sn gerçek {codec} donanım duman testi başlatılıyor...")
    with tempfile.NamedTemporaryFile(suffix=".mp4", delete=True) as tmp:
        cmd = [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=640x360:d=1",
            "-c:v",
            codec,
            "-preset",
            "p4",
            "-t",
            "1",
            tmp.name,
        ]
        try:
            subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15, text=True)
            log_event(f"{codec} duman testi BAŞARILI — gerçek NVIDIA NVENC donanımı doğrulandı.", "OK")
            return True, None, None
        except subprocess.CalledProcessError as exc:
            err = (exc.stderr or str(exc)).strip()
            log_event(f"{codec} duman testi başarısız: {err[:220]}", "ERR")
            return False, "NVENC_UNSUPPORTED", f"{codec} donanım testi başarısız: {err[:240]}"
        except Exception as exc:
            log_event(f"{codec} test hatası: {str(exc)[:220]}", "ERR")
            return False, "NVENC_UNSUPPORTED", str(exc)[:240]


@app.get("/health")
def health(authorization: Optional[str] = Header(default=None)):
    require_bearer(authorization)
    return {
        "ok": True,
        "service": "tg-nexora-colab-gpu-worker",
        "tunnelUrl": CURRENT_TUNNEL_URL,
        "tunnelStatus": TUNNEL_STATUS,
    }


@app.get("/logs")
def get_logs(
    limit: int = Query(default=120, ge=10, le=350),
    authorization: Optional[str] = Header(default=None),
):
    require_bearer(authorization)
    with LOG_LOCK:
        items = list(LOG_BUFFER)[-limit:]
    with STATE_LOCK:
        t_url = CURRENT_TUNNEL_URL
        t_status = TUNNEL_STATUS
        hs = LAST_HANDSHAKE_RESULT
    return {
        "ok": True,
        "workerStartedAt": WORKER_STARTED_AT,
        "tunnelUrl": t_url,
        "tunnelStatus": t_status,
        "lastHandshake": hs,
        "logs": items,
    }


@app.get("/capabilities")
def capabilities(authorization: Optional[str] = Header(default=None)):
    require_bearer(authorization)
    hw = probe_hardware()
    log_event(f"Donanım taraması: GPU={hw.get('gpuName') or 'YOK'} · H264={hw.get('nvencH264')} · HEVC={hw.get('nvencHevc')}")
    return {**hw, "smokeTestPassed": False}


class VerifyRequest(BaseModel):
    codec: str = "h264_nvenc"


@app.post("/verify-gpu")
def verify_gpu(req: VerifyRequest, authorization: Optional[str] = Header(default=None)):
    require_bearer(authorization)
    log_event(f"Panel tarafından donanım doğrulaması istendi (codec={req.codec}).")
    hw = probe_hardware()
    if not hw["driverOk"]:
        log_event("NVIDIA sürücüsü bulunamadı (nvidia-smi başarısız). Colab'da T4 GPU çalışma zamanını seçin.", "ERR")
        return {**hw, "smokeTestPassed": False, "errorCode": "NVIDIA_DRIVER_MISSING"}
    if not hw["gpuDetected"]:
        log_event("Fiziksel GPU tespit edilemedi.", "ERR")
        return {**hw, "smokeTestPassed": False, "errorCode": "GPU_NOT_FOUND"}
    if not hw["ffmpegGpuSupported"]:
        log_event("FFmpeg NVENC desteği bulunamadı.", "ERR")
        return {**hw, "smokeTestPassed": False, "errorCode": "FFMPEG_GPU_UNSUPPORTED"}

    ok, err_code, err_detail = run_real_nvenc_smoke_test(req.codec)
    return {
        **hw,
        "smokeTestPassed": ok,
        "errorCode": err_code,
        "errorDetail": err_detail,
    }


class TranscodeJobRequest(BaseModel):
    jobId: str
    sourceUrl: str
    codec: str = "h264_nvenc"
    useNvdec: bool = True
    preserveSourceResolution: bool = True
    allowSoftwareFallback: bool = False
    timeoutSec: int = 120


@app.post("/jobs/transcode")
def run_transcode_job(req: TranscodeJobRequest, authorization: Optional[str] = Header(default=None)):
    require_bearer(authorization)
    started = time.time()
    log_event(f"Yeni GPU görevi başlatılıyor: {req.jobId} · codec={req.codec} · kaynak={req.sourceUrl[:90]}")
    hw = probe_hardware()

    codec = "hevc_nvenc" if req.codec == "hevc_nvenc" else "h264_nvenc"
    nvenc_ready = hw["nvencHevc"] if codec == "hevc_nvenc" else hw["nvencH264"]
    acceleration_used = "nvidia-nvenc"

    if not hw["gpuDetected"] or not nvenc_ready:
        if not req.allowSoftwareFallback:
            code = "GPU_NOT_FOUND" if not hw["gpuDetected"] else "NVENC_UNSUPPORTED"
            log_event(f"Görev reddedildi ({code}): donanımsal NVENC hazır değil.", "ERR")
            return {
                "ok": False,
                "jobId": req.jobId,
                "gpuName": hw["gpuName"],
                "errorCode": code,
                "errorMessage": f"{codec} kullanılamıyor ve sessiz CPU geçişi politika gereği devre dışı.",
            }
        codec = "libx264"
        acceleration_used = "software-explicit"
        log_event("Açık izinle yazılımsal libx264 moduna geçildi.", "WARN")

    with tempfile.NamedTemporaryFile(suffix=".mp4", delete=True) as tmp_out:
        cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "warning", "-stats"]
        if acceleration_used == "nvidia-nvenc" and req.useNvdec and hw["nvdecH264"]:
            cmd += ["-hwaccel", "cuda", "-hwaccel_output_format", "cuda"]
        cmd += ["-i", req.sourceUrl]
        cmd += ["-c:v", codec, "-c:a", "aac", "-t", "30", "-movflags", "+faststart", tmp_out.name]
        log_event(f"FFmpeg çalıştırılıyor: {' '.join(cmd[:10])} ...")

        try:
            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1,
            )
            tail_lines: deque[str] = deque(maxlen=15)
            deadline = time.time() + max(15, min(600, req.timeoutSec))
            assert proc.stdout is not None
            last_progress_log = 0.0
            for raw_line in proc.stdout:
                line = raw_line.strip()
                if line:
                    tail_lines.append(line)
                    now_t = time.time()
                    if "frame=" in line:
                        if now_t - last_progress_log >= 2.0:
                            log_event(f"[FFmpeg {req.jobId}] {line[:160]}")
                            last_progress_log = now_t
                    else:
                        log_event(f"[FFmpeg {req.jobId}] {line[:180]}", "WARN")
                if time.time() > deadline:
                    proc.kill()
                    log_event(f"Görev {req.jobId} zaman aşımına uğradı.", "ERR")
                    return {
                        "ok": False,
                        "jobId": req.jobId,
                        "gpuName": hw["gpuName"],
                        "errorCode": "JOB_TIMEOUT",
                        "errorMessage": "FFmpeg GPU işlemi maksimum süre sınırını aştı.",
                    }

            rc = proc.wait(timeout=5)
            if rc != 0:
                err_msg = " | ".join(tail_lines)[-260:] or f"FFmpeg çıkış kodu {rc}"
                code = "NVENC_UNSUPPORTED" if "nvenc" in err_msg.lower() else "MEDIA_UNREADABLE"
                log_event(f"Görev {req.jobId} başarısız ({code}): {err_msg}", "ERR")
                return {
                    "ok": False,
                    "jobId": req.jobId,
                    "gpuName": hw["gpuName"],
                    "errorCode": code,
                    "errorMessage": err_msg,
                }

            size_bytes = os.path.getsize(tmp_out.name)
            if size_bytes < 1024:
                log_event(f"Görev {req.jobId}: Çıktı dosyası boş/geçersiz.", "ERR")
                return {
                    "ok": False,
                    "jobId": req.jobId,
                    "gpuName": hw["gpuName"],
                    "errorCode": "OUTPUT_VERIFICATION_FAILED",
                    "errorMessage": "Çıktı dosyası geçersiz veya boş üretildi.",
                }
            duration_ms = int((time.time() - started) * 1000)
            log_event(f"Görev {req.jobId} tamamlandı ({duration_ms} ms · {size_bytes // 1024} KB · {codec}).", "OK")
            return {
                "ok": True,
                "jobId": req.jobId,
                "accelerationUsed": acceleration_used,
                "gpuName": hw["gpuName"],
                "durationMs": duration_ms,
                "outputSummary": f"{codec} ({size_bytes // 1024} KB doğrulandı · kaynak çözünürlük korundu)",
            }
        except Exception as exc:
            log_event(f"Görev {req.jobId} istisnası: {str(exc)[:220]}", "ERR")
            return {
                "ok": False,
                "jobId": req.jobId,
                "gpuName": hw["gpuName"],
                "errorCode": "MEDIA_UNREADABLE",
                "errorMessage": str(exc)[:260] or "Medya kaynağı işlenemedi.",
            }


def ensure_cloudflared() -> Optional[str]:
    existing = shutil.which("cloudflared")
    if existing:
        log_event(f"Sistemde cloudflared bulundu: {existing}")
        return existing
    local_bin = "/tmp/cloudflared"
    if os.path.exists(local_bin) and os.path.getsize(local_bin) > 100_000:
        os.chmod(local_bin, os.stat(local_bin).st_mode | stat.S_IEXEC)
        log_event(f"Önbellekten cloudflared kullanılıyor: {local_bin}")
        return local_bin
    try:
        log_event("Cloudflared tünel aracı GitHub'dan indiriliyor...")
        url = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64"
        req = urllib.request.Request(url, headers={"User-Agent": "TG-NexoRA-Colab-Worker/1.2"})
        with urllib.request.urlopen(req, timeout=30) as resp, open(local_bin, "wb") as out_f:
            shutil.copyfileobj(resp, out_f)
        os.chmod(local_bin, os.stat(local_bin).st_mode | stat.S_IEXEC)
        log_event("Cloudflared başarıyla indirildi ve hazırlandı.", "OK")
        return local_bin
    except Exception as exc:
        log_event(f"Cloudflared indirilemedi: {exc}", "ERR")
        return None


def wait_for_local_server(port: int, timeout_s: float = 20.0) -> bool:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            req = urllib.request.Request(
                f"http://127.0.0.1:{port}/health",
                headers={"Authorization": f"Bearer {BRIDGE_TOKEN}"},
            )
            with urllib.request.urlopen(req, timeout=2) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.4)
    return False


def register_tunnel_with_panel(tunnel_url: str) -> None:
    global LAST_HANDSHAKE_RESULT
    if not PANEL_CALLBACK_URL:
        msg = f"Otomatik callback adresi yok; lütfen tünel adresini panele yapıştırın: {tunnel_url}"
        with STATE_LOCK:
            LAST_HANDSHAKE_RESULT = msg
        log_event(msg, "WARN")
        return
    try:
        log_event(f"Panel otomatik kaydı gönderiliyor -> {PANEL_CALLBACK_URL}")
        payload = json.dumps({"workerUrl": tunnel_url}).encode("utf-8")
        req = urllib.request.Request(
            PANEL_CALLBACK_URL,
            data=payload,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
                "Authorization": f"Bearer {BRIDGE_TOKEN}",
                "User-Agent": "TG-NexoRA-Colab-Worker/1.2",
            },
        )
        with urllib.request.urlopen(req, timeout=25) as resp:
            ctype = (resp.headers.get("Content-Type") or "").lower()
            body = resp.read().decode("utf-8", errors="replace")
            if "application/json" not in ctype:
                warn = (
                    f"Panel önizleme proxy'si JSON yerine HTML döndürdü (HTTP {resp.status}). "
                    f"Admin Panel -> GPU Hızlandırma Merkezi alanına şu adresi yapıştırın: {tunnel_url}"
                )
                with STATE_LOCK:
                    LAST_HANDSHAKE_RESULT = warn
                log_event(warn, "WARN")
                return
            parsed = json.loads(body)
            if parsed.get("ok"):
                ok_msg = f"Panel otomatik kaydı BAŞARILI! GPU={parsed.get('report', {}).get('gpuName') or 'Doğrulandı'}"
                with STATE_LOCK:
                    LAST_HANDSHAKE_RESULT = ok_msg
                log_event(ok_msg, "OK")
            else:
                warn = f"Panel yanıtı başarısız: {parsed.get('error') or body[:180]}"
                with STATE_LOCK:
                    LAST_HANDSHAKE_RESULT = warn
                log_event(warn, "WARN")
    except urllib.error.HTTPError as exc:
        warn = (
            f"Otomatik panel kaydı HTTP {exc.code} ile engellendi (önizleme/oturum koruması olabilir). "
            f"Admin Panel -> GPU Hızlandırma Merkezi 'Colab GPU İşçi URL' kutusuna şu adresi yapıştırın: {tunnel_url}"
        )
        with STATE_LOCK:
            LAST_HANDSHAKE_RESULT = warn
        log_event(warn, "WARN")
    except Exception as exc:
        warn = f"Otomatik panel kaydı yapılamadı ({exc}). Adresi panele elle yapıştırın: {tunnel_url}"
        with STATE_LOCK:
            LAST_HANDSHAKE_RESULT = warn
        log_event(warn, "WARN")


def start_auto_tunnel_thread() -> None:
    if not AUTO_TUNNEL:
        log_event("Otomatik tünel devre dışı (TG_AUTO_TUNNEL=0).", "WARN")
        return

    def _runner():
        global CURRENT_TUNNEL_URL, TUNNEL_STATUS
        cf_bin = ensure_cloudflared()
        if not cf_bin:
            with STATE_LOCK:
                TUNNEL_STATUS = "cloudflared_missing"
            return

        log_event(f"Yerel FastAPI işçisinin hazır olması bekleniyor (port {WORKER_PORT})...")
        if not wait_for_local_server(WORKER_PORT):
            with STATE_LOCK:
                TUNNEL_STATUS = "server_timeout"
            log_event("Yerel FastAPI sunucusu 20 sn içinde yanıt vermedi!", "ERR")
            return

        with STATE_LOCK:
            TUNNEL_STATUS = "connecting"
        log_event("Cloudflare Quick Tunnel başlatılıyor...")
        proc = subprocess.Popen(
            [cf_bin, "tunnel", "--no-autoupdate", "--url", f"http://127.0.0.1:{WORKER_PORT}"],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        )
        registered = False
        pattern = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com", re.IGNORECASE)
        assert proc.stdout is not None
        for raw_line in proc.stdout:
            line = raw_line.strip()
            if not line:
                continue
            if "ERR" in line or "failed" in line.lower() or "error" in line.lower():
                log_event(f"[cloudflared] {line[:200]}", "WARN")
            elif "Registered tunnel connection" in line or "Starting tunnel" in line:
                log_event(f"[cloudflared] {line[:180]}")

            m = pattern.search(line)
            if m and not registered:
                registered = True
                tunnel_url = m.group(0).strip()
                with STATE_LOCK:
                    CURRENT_TUNNEL_URL = tunnel_url
                    TUNNEL_STATUS = "connected"
                print("\n============================================================", flush=True)
                print(f"[TG GPU Worker] CANLI TÜNEL HAZIR: {tunnel_url}", flush=True)
                print("============================================================\n", flush=True)
                log_event(f"CANLI TÜNEL HAZIR: {tunnel_url}", "OK")
                time.sleep(2.5)
                register_tunnel_with_panel(tunnel_url)

        rc = proc.wait()
        with STATE_LOCK:
            TUNNEL_STATUS = f"exited_{rc}"
        log_event(f"Cloudflared tünel süreci sonlandı (çıkış kodu={rc}).", "ERR")

    t = threading.Thread(target=_runner, daemon=True)
    t.start()


if __name__ == "__main__":
    hw_boot = probe_hardware()
    log_event(f"TG NexoRA TV Colab GPU İşçisi başlatılıyor (GPU={hw_boot.get('gpuName') or 'YOK'}, NVENC_H264={hw_boot.get('nvencH264')})")
    if not os.environ.get("TG_GPU_BRIDGE_TOKEN") and not os.environ.get("TG_COLAB_BRIDGE_TOKEN"):
        log_event(f"UYARI: TG_GPU_BRIDGE_TOKEN ayarlanmadı. Geçici token üretildi.", "WARN")
    start_auto_tunnel_thread()
    uvicorn.run(app, host="0.0.0.0", port=WORKER_PORT, log_level="info")
