/**
 * Compatibility wrapper forwarding legacy callers to the real 4-stage dubbing engine.
 * All fabricated dialogue pools (GENRE_DIALOGUES) have been removed.
 */

import {
  runRealDubbingPipeline,
  type RealDubbingRequest,
  type RealDubbingResponse,
} from "./real-dubbing.server.ts";

export type DubbingRequest = RealDubbingRequest;
export type DubbingResponse = RealDubbingResponse;

export async function generateLiveDubbingDialogue(req: DubbingRequest): Promise<DubbingResponse> {
  return runRealDubbingPipeline(req);
}
