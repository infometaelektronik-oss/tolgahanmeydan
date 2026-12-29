/**
 * Client-side helpers for the real 4-stage free Turkish Live Dubbing engine.
 * Captures real subtitle cues, optional video frames (for speaker gender/age analysis),
 * optional short audio clips (for Gemini multimodal audio dubbing), and plays returned Turkish MP3 audio
 * while smoothly ducking the original video volume.
 */

export type DubbingVoiceRole =
  | "male"
  | "female"
  | "girl"
  | "boy"
  | "child"
  | "elder_male"
  | "elder_female"
  | "narrator";

export interface DubbingVoiceOption {
  id: DubbingVoiceRole;
  label: string;
  emoji: string;
  voice: string;
  pitch: string;
}

export interface DubbingStatusResponse {
  ok: boolean;
  provider?: "gemini" | "nvidia_fallback";
  geminiReady?: boolean;
  visionReady: boolean;
  visionModel: string;
  translateReady: boolean;
  translateModel: string;
  ttsReady: boolean;
  ttsEngine: string;
  sttReady: boolean;
  sttModel: string | null;
  ffmpegReady: boolean;
  freeOnly: boolean;
  profiles: DubbingVoiceOption[];
}

export interface DubbingResult {
  ok: boolean;
  reason?: string;
  message?: string;
  inputSource?: "subtitle" | "gemini_audio";
  detectedLang?: string;
  sourceText?: string;
  dialogue?: string;
  speaker?: DubbingVoiceRole;
  speakerLabel?: string;
  speakerEmoji?: string;
  speakerSource?: "gemini_multimodal" | "vision" | "text" | "manual" | "previous";
  emotion?: string;
  sceneNote?: string;
  voice?: string;
  pitch?: string;
  rate?: string;
  audioBase64?: string;
  audioMime?: string;
}

export function captureVideoFrameBase64(video: HTMLVideoElement | null): string | null {
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
  try {
    const targetW = Math.min(384, video.videoWidth);
    const targetH = Math.max(180, Math.round((video.videoHeight / video.videoWidth) * targetW));
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, targetW, targetH);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.62);
    return dataUrl.length > 200 ? dataUrl : null;
  } catch {
    // Tainted canvas (CORS stream) — server falls back to ffmpeg frame grab
    return null;
  }
}

export function readActiveSubtitleCue(video: HTMLVideoElement | null): string | null {
  if (!video || !video.textTracks || video.textTracks.length === 0) return null;
  const parts: string[] = [];
  for (let i = 0; i < video.textTracks.length; i++) {
    const track = video.textTracks[i];
    if (track.mode === "disabled") continue;
    const cues = track.activeCues;
    if (!cues || cues.length === 0) continue;
    for (let j = 0; j < cues.length; j++) {
      const cue = cues[j] as TextTrackCue & { text?: string };
      if (typeof cue.text === "string" && cue.text.trim()) {
        parts.push(
          cue.text
            .replace(/<[^>]+>/g, " ")
            .replace(/\{[^}]+\}/g, " ")
            .replace(/\s+/g, " ")
            .trim()
        );
      }
    }
  }
  const merged = Array.from(new Set(parts.filter(Boolean))).join(" ").trim();
  return merged.length >= 2 ? merged.slice(0, 420) : null;
}

export async function recordVideoAudioChunk(
  video: HTMLVideoElement | null,
  durationMs = 4500
): Promise<{ audioBase64: string; audioMime: string } | null> {
  if (!video || video.paused || video.ended || video.readyState < 2) return null;
  if (typeof MediaRecorder === "undefined") return null;

  try {
    const vAny = video as HTMLVideoElement & {
      captureStream?: () => MediaStream;
      mozCaptureStream?: () => MediaStream;
    };
    const stream = vAny.captureStream?.() || vAny.mozCaptureStream?.();
    if (!stream) return null;
    const audioTracks = stream.getAudioTracks();
    if (!audioTracks || audioTracks.length === 0) return null;

    const audioStream = new MediaStream(audioTracks);
    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "";

    const recorder = mimeType
      ? new MediaRecorder(audioStream, { mimeType, audioBitsPerSecond: 32000 })
      : new MediaRecorder(audioStream);

    const chunks: Blob[] = [];
    const blob = await new Promise<Blob | null>((resolve) => {
      const timer = window.setTimeout(() => {
        try {
          if (recorder.state === "recording") recorder.stop();
        } catch {
          resolve(null);
        }
      }, durationMs);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onerror = () => {
        window.clearTimeout(timer);
        resolve(null);
      };
      recorder.onstop = () => {
        window.clearTimeout(timer);
        resolve(chunks.length > 0 ? new Blob(chunks, { type: recorder.mimeType || mimeType || "audio/webm" }) : null);
      };
      try {
        recorder.start();
      } catch {
        window.clearTimeout(timer);
        resolve(null);
      }
    });

    if (!blob || blob.size < 600) return null;
    const base64 = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    if (!base64) return null;
    return { audioBase64: base64, audioMime: blob.type || "audio/webm" };
  } catch {
    return null;
  }
}

export function base64AudioToObjectUrl(base64: string, mime = "audio/mpeg"): string {
  const clean = base64.includes(",") ? base64.split(",")[1] : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mime });
  return URL.createObjectURL(blob);
}
