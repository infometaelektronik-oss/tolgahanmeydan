import { useState } from "react";

export type Enrichment = {
  posterUrl?: string;
  backdropUrl?: string;
  summary?: string;
  network?: string;
  nextAirDate?: string;
};

const cache = new Map<string, Enrichment>();

export function useEnrichment(_titles: string[]) {
  useState(0);
  return (title: string): Enrichment | undefined => cache.get(title);
}
