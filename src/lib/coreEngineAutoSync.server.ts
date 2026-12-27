import { fetchAllCoreEngineStreams, type CoreEngineStream } from "./coreEngineSync.server.ts";

export interface AutoSyncOptions {
  /** Senkronizasyon aralığı (varsayılan: 10 dakika) */
  intervalMs?: number;
  /** Son senkron zamanını kalıcı yerden okuma (ör. DB / dosya) */
  loadCursor: () => Promise<string | null> | string | null;
  /** Başarılı tur sonunda yeni serverTime değerini kaydetme */
  saveCursor: (serverTime: string) => Promise<void> | void;
  /** Gelen kayıtları id üzerinden kendi veritabanına upsert etme (silme yapma; is_active=false ise pasife al) */
  onUpsert: (items: CoreEngineStream[]) => Promise<void> | void;
  /** İsteğe bağlı log */
  onLog?: (msg: string) => void;
}

export function startCoreEngineAutoSync(opts: AutoSyncOptions) {
  const intervalMs = Math.max(60_000, opts.intervalMs ?? 10 * 60 * 1000);
  let running = false;
  let stopped = false;

  const runOnce = async (reason: "startup" | "interval" | "manual") => {
    if (running || stopped) return;
    running = true;
    try {
      const lastCursor = await opts.loadCursor();
      const mode = lastCursor ? "delta" : "full";
      opts.onLog?.(`[CoreEngineSync] ${reason} (${mode}) başladı...`);

      const { serverTime, totalSynced } = await fetchAllCoreEngineStreams({
        updatedAfter: lastCursor || undefined,
        status: lastCursor ? "all" : "active",
        limit: 250,
        onPage: async (page) => {
          await opts.onUpsert(page);
        },
      });

      await opts.saveCursor(serverTime);
      opts.onLog?.(`[CoreEngineSync] Tamamlandı: ${totalSynced} kayıt işlendi (cursor: ${serverTime}).`);
    } catch (err: any) {
      // Hata olursa cursor ilerletilmez; bir sonraki turda kaldığı yerden güvenle devam eder.
      opts.onLog?.(`[CoreEngineSync] Hata: ${err?.message || String(err)}`);
    } finally {
      running = false;
    }
  };

  // İlk açılışta sunucuyu bekletmeden 5 saniye sonra başlat
  const startupTimer = setTimeout(() => void runOnce("startup"), 5_000);
  const loopTimer = setInterval(() => void runOnce("interval"), intervalMs);
  startupTimer.unref?.();
  loopTimer.unref?.();

  return {
    runNow: () => runOnce("manual"),
    stop: () => {
      stopped = true;
      clearTimeout(startupTimer);
      clearInterval(loopTimer);
    },
  };
}
