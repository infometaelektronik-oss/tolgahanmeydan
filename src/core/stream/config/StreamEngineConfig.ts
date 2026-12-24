import { z } from "zod";

export const StreamEngineConfigSchema = z.object({
  requestTimeoutMs: z.number().int().min(1000).max(120000).default(15000),
  maxConcurrentSessions: z.number().int().min(1).max(500).default(100),
  validateOnOpen: z.boolean().default(false),
  enableAiAgents: z.boolean().default(true),
  enableAutomation: z.boolean().default(true),
  enableCrawler: z.boolean().default(true),
  enableSelfHealing: z.boolean().default(true),
  blockedHosts: z
    .array(z.string().min(1))
    .default(["ais-dev-huuxdzemgo7ekmtcd74fbq"]),
  sqlitePath: z.string().min(1).optional(),
});

export type StreamEngineConfig = z.infer<typeof StreamEngineConfigSchema>;

export function parseStreamEngineConfig(
  input: Partial<StreamEngineConfig> = {},
): StreamEngineConfig {
  return StreamEngineConfigSchema.parse(input);
}
