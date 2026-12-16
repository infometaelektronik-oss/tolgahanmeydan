// SERVER-ONLY: Yayın kalitesi ölçümü (çözünürlük / bitrate / FPS) ve
// düşük kaliteli yayınların otomatik pasife çekilmesi.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { loadStore, saveStore } from "../db/native-db.ts";
import { upsertStreamsBatchToSql } from "./cloudsql-sync.server.ts";
import { fetchUpstreamWithTlsFallback } from "./m3u-vision-agent.server.ts";

const execFileAsync = promisify(execFile);

export type QualityInfo = {
  width: number | null;
  height: number | null;
  bitrateKbps: number | null;
  fps: number | null;
  label: string | null;
};

const TIMEOUT_MS = 9000;

export function labelFor(height: number | null): string | null {
  if (!height) return null;
  if (height >= 2000) return "4K";
  if (height >= 1350) return "2K";
  if (height >= 1000) return "1080p";
  if (height >= 700) return "720p";
  if (height >= 520) return "576p";
  if (height >= 460) return "480p";
  return `${height}p`;
}

/** HLS master playlist'ten en yüksek varyantın kalite bilgisini çıkarır. */
export function parseHlsQuality(manifest: string): QualityInfo {
  const out: QualityInfo = { width: null, height: null, bitrateKbps: null, fps: null, label: null };
  const lines = manifest.split(/\r?\n/);
  for (const line of lines) {
    if (!line.startsWith("#EXT-X-STREAM-INF")) continue;
    const res = /RESOLUTION=(\d+)x(\d+)/i.exec(line);
    const bw = /(?:AVERAGE-)?BANDWIDTH=(\d+)/i.exec(line);
    const fr = /FRAME-RATE=([\d.]+)/i.exec(line);
    const height = res ? Number(res[2]) : null;
    if (height && (!out.height || height > out.height)) {
      out.width = res ? Number(res[1]) : null;
      out.height = height;
      out.fps = fr ? Number(fr[1]) : out.fps;
      out.bitrateKbps = bw ? Math.round(Number(bw[1]) / 1000) : out.bitrateKbps;
    } else if (!out.height) {
      if (bw) out.bitrateKbps = Math.round(Number(bw[1]) / 1000);
      if (fr) out.fps = Number(fr[1]);
    }
  }
  out.label = labelFor(out.height);
  return out;
}

async function probeWithFfprobe(url: string): Promise<QualityInfo> {
  const empty: QualityInfo = { width: null, height: null, bitrateKbps: null, fps: null, label: null };
  try {
    const args = [
      "-v",
      "error",
      "-tls_verify",
      "0",
      "-rw_timeout",
      "7000000",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height,r_frame_rate,bit_rate",
      "-of",
      "json",
      url,
    ];
    const { stdout } = await execFileAsync("ffprobe", args, {
      timeout: TIMEOUT_MS,
      maxBuffer: 512 * 1024,
    });
    const parsed = JSON.parse(stdout || "{}");
    const stream = Array.isArray(parsed.streams) ? parsed.streams[0] : null;
    if (!stream) return empty;
    const width = Number(stream.width) || null;
    const height = Number(stream.height) || null;
    let fps: number | null = null;
    if (typeof stream.r_frame_rate === "string" && stream.r_frame_rate.includes("/")) {
      const [num, den] = stream.r_frame_rate.split("/").map(Number);
      if (num > 0 && den > 0) fps = Math.round((num / den) * 100) / 100;
    }
    const br = Number(stream.bit_rate) || 0;
    const bitrateKbps = br > 0 ? Math.round(br / 1000) : null;
    return {
      width,
      height,
      bitrateKbps,
      fps,
      label: labelFor(height),
    };
  } catch {
    return empty;
  }
}

export async function probeQuality(url: string): Promise<QualityInfo> {
  const empty: QualityInfo = { width: null, height: null, bitrateKbps: null, fps: null, label: null };
  const { validatePublicHttpUrl } = await import("./url-security.server.ts");
  try {
    validatePublicHttpUrl(url);
  } catch {
    return empty;
  }
  try {
    const u = new URL(url);
    const res = await fetchUpstreamWithTlsFallback(url, {
      timeoutMs: 6500,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Referer: `${u.protocol}//${u.host}/`,
        Origin: `${u.protocol}//${u.host}`,
        Range: "bytes=0-65535",
      },
    });
    if (res.ok) {
      const text = await res.text();
      if (text.includes("#EXT-X-STREAM-INF")) {
        const parsed = parseHlsQuality(text);
        if (parsed.height) return parsed;
      }
    }
  } catch {
    // Fallback to ffprobe below
  }

  const ff = await probeWithFfprobe(url);
  if (ff.height) return ff;

  const hint = /(\d{3,4})p/i.exec(url);
  const height = hint ? Number(hint[1]) : null;
  return { width: null, height, bitrateKbps: null, fps: null, label: labelFor(height) };
}

export type QualitySweepResult = {
  checked: number;
  measured: number;
  deactivated: number;
  hd1080Count: number;
};

/** Yayınların kalitesini ölçer, 1080p+ önceliğini etiketler; çalışan düşük çözünürlüklü yayınları kapatmaz. */
export async function runQualitySweep(limit = 40, minHeight = 1080): Promise<QualitySweepResult> {
  const { logAudit } = await import("./audit.server.ts");
  const store = loadStore(true);
  const all = (store.user_streams || []).filter(
    (s: any) => !s.deleted_at && s.source_url && (s.is_active !== false || String(s.quarantine_reason || "").startsWith("low_quality")),
  );
  all.sort((a: any, b: any) => {
    const ta = a.quality_checked_at ? new Date(a.quality_checked_at).getTime() : 0;
    const tb = b.quality_checked_at ? new Date(b.quality_checked_at).getTime() : 0;
    return ta - tb;
  });
  const rows = all.slice(0, Math.max(1, limit));

  const result: QualitySweepResult = { checked: 0, measured: 0, deactivated: 0, hd1080Count: 0 };
  const touched: any[] = [];
  const queue = [...rows];
  const workers = Array.from({ length: 4 }).map(async () => {
    while (queue.length) {
      const row = queue.shift();
      if (!row) break;
      result.checked++;
      const q = await probeQuality(row.source_url);
      if (q.height) result.measured++;
      row.video_width = q.width;
      row.video_height = q.height;
      row.bitrate_kbps = q.bitrateKbps;
      row.fps = q.fps;
      if (q.label) row.quality_label = q.label;
      if (q.height && q.height >= 1080) result.hd1080Count++;
      row.quality_checked_at = new Date().toISOString();
      row.updated_at = row.quality_checked_at;
      // Restore if previously quarantined solely for lower resolution
      if (typeof row.quarantine_reason === "string" && row.quarantine_reason.startsWith("low_quality")) {
        row.is_active = true;
        row.status = "active";
        row.quarantine_reason = null;
        row.failure_count = 0;
      }
      touched.push(row);
    }
  });
  await Promise.all(workers);

  if (touched.length > 0) {
    saveStore(store);
    await upsertStreamsBatchToSql(touched).catch(() => 0);
  }

  await logAudit({
    action: "quality.sweep",
    source: "system",
    level: "success",
    message: `Kalite taraması · ${result.checked} yayın · ${result.measured} ölçüldü (${result.hd1080Count} adet 1080p+) · çalışan düşük çözünürlükler korundu`,
    meta: { ...result, preferredHeight: minHeight },
  });
  return result;
}
