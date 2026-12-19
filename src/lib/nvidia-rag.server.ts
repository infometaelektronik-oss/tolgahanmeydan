// SERVER-ONLY: NVIDIA NIM Embedding & Semantic RAG Search for TG NexoRA TV Catalog
// Implements retrieval workflows using live NVIDIA NIM embedding models with
// fast local Turkish-normalized lexical fallback when embeddings are unavailable.

import { NVIDIA_NIM_BASE_URL, getNvidiaNimApiKey } from "./nvidia-nim.server.ts";

export const NVIDIA_EMBED_MODELS = [
  "nvidia/nemotron-3.5-embed-8b",
  "nvidia/nemotron-3.5-embed-1b",
  "nvidia/llama-3.2-nv-embedqa-1b-v1",
  "nvidia/nv-embedqa-mistral-7b-v2",
] as const;

export interface SearchableStream {
  id: string;
  title: string;
  category?: string;
  sub_category?: string;
  country?: string;
  is_foreign?: boolean;
  description?: string;
  poster?: string;
  logo?: string;
}

export interface SemanticSearchResult {
  id: string;
  title: string;
  category?: string;
  subCategory?: string;
  country?: string;
  score: number;
}

export interface SemanticSearchResponse {
  ok: boolean;
  engine: "nvidia-nim-embed" | "lexical-fallback";
  model: string;
  results: SemanticSearchResult[];
  note?: string;
}

function normalizeTr(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (!len) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

function lexicalScore(query: string, stream: SearchableStream): number {
  const qNorm = normalizeTr(query);
  if (!qNorm) return 0;
  const hay = normalizeTr(`${stream.title} ${stream.sub_category || ""} ${stream.category || ""} ${stream.country || ""} ${stream.description || ""}`);
  if (!hay) return 0;
  if (hay.includes(qNorm)) return 0.95;
  const tokens = qNorm.split(" ").filter((t) => t.length >= 2);
  if (!tokens.length) return 0;
  let matched = 0;
  for (const tok of tokens) {
    if (hay.includes(tok)) matched++;
  }
  return matched / tokens.length;
}

async function fetchNvidiaEmbeddings(
  texts: string[],
  inputType: "query" | "passage",
  timeoutMs = 10_000,
): Promise<{ ok: boolean; model: string; vectors?: number[][]; error?: string }> {
  const apiKey = getNvidiaNimApiKey();
  if (!apiKey) {
    return { ok: false, model: "none", error: "NVIDIA_API_KEY tanımlı değil" };
  }

  let lastErr = "";
  for (const model of NVIDIA_EMBED_MODELS) {
    try {
      const res = await fetch(`${NVIDIA_NIM_BASE_URL}/embeddings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          input: texts,
          input_type: inputType,
          encoding_format: "float",
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!res.ok) {
        lastErr = `${model}: HTTP ${res.status}`;
        continue;
      }

      const json = (await res.json()) as {
        model?: string;
        data?: Array<{ index?: number; embedding?: number[] }>;
      };
      const items = (json.data || []).slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      const vectors = items.map((d) => d.embedding || []);
      if (vectors.length === texts.length && vectors.every((v) => v.length > 0)) {
        return { ok: true, model: json.model || model, vectors };
      }
      lastErr = `${model}: eksik vektör yanıtı`;
    } catch (e: unknown) {
      lastErr = `${model}: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  return { ok: false, model: "none", error: lastErr || "Embedding yanıtı alınamadı" };
}

export async function semanticSearchCatalog(
  query: string,
  catalog: SearchableStream[],
  limit = 12,
): Promise<SemanticSearchResponse> {
  const cleanQuery = String(query || "").trim().slice(0, 300);
  if (!cleanQuery || catalog.length === 0) {
    return { ok: true, engine: "lexical-fallback", model: "local-lexical", results: [] };
  }

  // First pre-select up to 40 best lexical candidates (plus diverse top entries) so embedding latency stays low.
  const preRanked = catalog
    .map((s) => ({ stream: s, lex: lexicalScore(cleanQuery, s) }))
    .sort((a, b) => b.lex - a.lex);

  const candidates = preRanked.slice(0, 36).map((x) => x.stream);
  const candidateTexts = candidates.map((s) =>
    `${s.title} | ${s.category || "Live TV"} | ${s.sub_category || ""} | ${s.country || (s.is_foreign ? "Yabancı" : "Türkiye")} ${s.description ? `| ${s.description.slice(0, 120)}` : ""}`.trim(),
  );

  const [qEmbed, pEmbed] = await Promise.all([
    fetchNvidiaEmbeddings([cleanQuery], "query", 9000),
    fetchNvidiaEmbeddings(candidateTexts, "passage", 11000),
  ]);

  if (qEmbed.ok && pEmbed.ok && qEmbed.vectors?.[0] && pEmbed.vectors) {
    const qVec = qEmbed.vectors[0];
    const ranked = candidates
      .map((s, idx) => {
        const sem = cosineSimilarity(qVec, pEmbed.vectors![idx]);
        const lex = lexicalScore(cleanQuery, s);
        const score = Number((sem * 0.72 + lex * 0.28).toFixed(4));
        return {
          id: String(s.id),
          title: s.title,
          category: s.category,
          subCategory: s.sub_category,
          country: s.country,
          score,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    return {
      ok: true,
      engine: "nvidia-nim-embed",
      model: qEmbed.model,
      results: ranked,
    };
  }

  const fallbackResults = preRanked
    .filter((x) => x.lex > 0)
    .slice(0, limit)
    .map(({ stream: s, lex }) => ({
      id: String(s.id),
      title: s.title,
      category: s.category,
      subCategory: s.sub_category,
      country: s.country,
      score: Number(lex.toFixed(4)),
    }));

  return {
    ok: true,
    engine: "lexical-fallback",
    model: "local-lexical",
    results: fallbackResults,
    note: qEmbed.error || pEmbed.error,
  };
}
