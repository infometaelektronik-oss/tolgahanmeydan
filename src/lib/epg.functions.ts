import { createServerFn } from "@tanstack/react-start";
import type { LiveEpgChannel } from "./epg.server.ts";

export type { LiveEpgChannel, LiveEpgProgramme } from "./epg.server.ts";

export const getLiveEpgSchedule = createServerFn({ method: "GET" })
  .handler(async (): Promise<{
    channels: LiveEpgChannel[];
    syncedAt: string;
    timezone: string;
  }> => {
    if (typeof window !== "undefined") {
      const res = await fetch("/api/epg/schedule", { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`EPG schedule HTTP ${res.status}`);
      return res.json();
    }
    const modPath = "./epg.server";
    const { getLiveEpgScheduleData } = await import(/* @vite-ignore */ modPath);
    return getLiveEpgScheduleData(false);
  });

export const syncLiveEpgNow = createServerFn({ method: "POST" })
  .handler(async (): Promise<{
    channels: LiveEpgChannel[];
    syncedAt: string;
    timezone: string;
  }> => {
    if (typeof window !== "undefined") {
      const res = await fetch("/api/epg/sync", {
        method: "POST",
        headers: { Accept: "application/json" },
      });
      if (!res.ok) throw new Error(`EPG sync HTTP ${res.status}`);
      return res.json();
    }
    const modPath = "./epg.server";
    const { getLiveEpgScheduleData } = await import(/* @vite-ignore */ modPath);
    return getLiveEpgScheduleData(true);
  });
