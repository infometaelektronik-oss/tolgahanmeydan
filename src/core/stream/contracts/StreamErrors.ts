export const StreamErrorCode = {
  ENGINE_NOT_INITIALIZED: "ENGINE_NOT_INITIALIZED",
  INVALID_SOURCE: "INVALID_SOURCE",
  SESSION_NOT_FOUND: "SESSION_NOT_FOUND",
  ENGINE_INTERNAL_ERROR: "ENGINE_INTERNAL_ERROR",
  DISPOSED_INSTANCE: "DISPOSED_INSTANCE",
} as const;

export type StreamErrorCode = (typeof StreamErrorCode)[keyof typeof StreamErrorCode];

export class StreamEngineError extends Error {
  public readonly code: StreamErrorCode;
  public readonly details?: string;

  constructor(code: StreamErrorCode, message?: string, details?: string) {
    super(message || code);
    this.name = "StreamEngineError";
    this.code = code;
    this.details = details;
  }
}

export const StreamErrors = StreamErrorCode;
