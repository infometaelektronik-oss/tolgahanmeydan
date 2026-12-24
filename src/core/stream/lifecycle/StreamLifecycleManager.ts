import { StreamErrorCode, StreamEngineError } from "../contracts/StreamErrors.ts";

export class StreamLifecycleManager {
  private initialized = false;
  private disposed = false;
  private initPromise: Promise<void> | null = null;

  public isInitialized(): boolean {
    return this.initialized;
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public async initialize(onInit: () => Promise<void> | void): Promise<void> {
    if (this.disposed) {
      throw new StreamEngineError(
        StreamErrorCode.DISPOSED_INSTANCE,
        "Core Stream Engine instance has already been disposed.",
      );
    }
    // Idempotent: repeated initialize calls reuse completion or in-flight promise
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        await onInit();
        this.initialized = true;
      } catch (err) {
        this.initPromise = null;
        throw err instanceof StreamEngineError
          ? err
          : new StreamEngineError(
              StreamErrorCode.ENGINE_INTERNAL_ERROR,
              err instanceof Error ? err.message : "Initialization failed.",
            );
      }
    })();

    return this.initPromise;
  }

  public assertReady(): void {
    if (this.disposed) {
      throw new StreamEngineError(
        StreamErrorCode.DISPOSED_INSTANCE,
        "Core Stream Engine instance has been disposed.",
      );
    }
    if (!this.initialized) {
      throw new StreamEngineError(
        StreamErrorCode.ENGINE_NOT_INITIALIZED,
        "Core Stream Engine must be initialized before use.",
      );
    }
  }

  public async dispose(onDispose: () => Promise<void> | void): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.initialized = false;
    this.initPromise = null;
    await onDispose();
  }
}
