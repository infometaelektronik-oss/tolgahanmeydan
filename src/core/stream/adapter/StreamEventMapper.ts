import type { StreamErrorCode } from "../contracts/StreamErrors.ts";
import type { StreamState, StreamStateEvent } from "../contracts/StreamModels.ts";

export class StreamEventMapper {
  public toStateEvent(
    sessionId: string,
    previousState: StreamState,
    state: StreamState,
    reason?: string,
    errorCode?: StreamErrorCode,
  ): StreamStateEvent {
    return {
      sessionId,
      previousState,
      state,
      timestamp: new Date().toISOString(),
      reason,
      errorCode,
    };
  }
}
