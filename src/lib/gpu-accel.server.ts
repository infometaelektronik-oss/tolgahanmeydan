// SERVER-ONLY: Runtime GPU & Hardware Acceleration Detector with Safe CPU Fallback
// Non-blocking and safe for Cloud Run regions without GPU (e.g. europe-west2) and local dev.

import fs from "node:fs";
import os from "node:os";

export type GpuAccelerationStatus = {
  requestedMode: string;
  gpuAvailable: boolean;
  accelerator: "nvidia-l4" | "nvidia-nvenc" | "cpu-fallback";
  region: string;
  gpuRegionSupported: boolean;
  recommendedGpuRegion: string;
  cpuCores: number;
  ffmpegVideoCodec: "h264_nvenc" | "copy-or-libx264";
};

const GPU_SUPPORTED_CLOUD_RUN_REGIONS = new Set([
  "us-central1",
  "us-east4",
  "europe-west1",
  "europe-west4",
  "asia-southeast1",
  "asia-south1",
]);

let cachedStatus: GpuAccelerationStatus | null = null;

export function detectGpuAcceleration(): GpuAccelerationStatus {
  if (cachedStatus) return cachedStatus;

  const requestedMode: string = "auto";
  const region = (process.env.GOOGLE_CLOUD_REGION || "europe-west2").trim();
  const gpuRegionSupported = GPU_SUPPORTED_CLOUD_RUN_REGIONS.has(region);

  let hasNvidiaDevice = false;
  if (requestedMode !== "disabled" && requestedMode !== "cpu") {
    try {
      const visible = (process.env.NVIDIA_VISIBLE_DEVICES || "").trim().toLowerCase();
      const hasDev =
        fs.existsSync("/dev/nvidia0") ||
        fs.existsSync("/dev/nvidiactl");
      hasNvidiaDevice = hasDev || (visible !== "" && visible !== "void" && visible !== "none" && requestedMode === "nvidia-l4");
    } catch {
      hasNvidiaDevice = false;
    }
  }

  const gpuAvailable = hasNvidiaDevice;
  const accelerator: GpuAccelerationStatus["accelerator"] = gpuAvailable
    ? requestedMode === "nvidia-l4"
      ? "nvidia-l4"
      : "nvidia-nvenc"
    : "cpu-fallback";

  cachedStatus = {
    requestedMode,
    gpuAvailable,
    accelerator,
    region,
    gpuRegionSupported,
    recommendedGpuRegion: "europe-west4",
    cpuCores: Math.max(1, os.cpus()?.length || 2),
    ffmpegVideoCodec: gpuAvailable ? "h264_nvenc" : "copy-or-libx264",
  };

  return cachedStatus;
}
