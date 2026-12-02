/**
 * Hybrid Engram Memory Adapter (`ai-core/hybrid-engram.ts`).
 * Provides fast tokenized full-text relevance ranking over local SQLite `engram_observations`
 * (strictly returning `status = 'active'` observations so quarantined items never poison prompts)
 * AND optionally enriches context from a connected federated `engram mcp --tools=agent` server
 * when `engram.exe` is installed and connected on the host machine.
 */

import type { P2PDatabaseService, EngramObservationRecord } from '../db/database';
import { mcpFederationClient } from '../mcp-federation';

export interface HybridEngramMatch {
  source: 'LOCAL_SQLITE' | 'ENGRAM_MCP_FEDERATED';
  topicKey: string;
  type: string;
  what: string;
  why?: string;
  learned?: string;
  score: number;
}

const STOP_WORDS = new Set([
  'para', 'como', 'esto', 'esta', 'este', 'unos', 'unas', 'pero', 'porque',
  'cuando', 'donde', 'sobre', 'entre', 'hacia', 'desde', 'hasta', 'todo',
  'toda', 'todos', 'todas', 'with', 'from', 'that', 'this', 'what', 'have',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
}

export function rankLocalEngramObservations(
  observations: EngramObservationRecord[],
  query: string,
  limit = 6,
): HybridEngramMatch[] {
  const active = observations.filter((o) => o.status === 'active');
  const tokens = tokenize(query);

  const scored = active.map((obs) => {
    const haystack = `${obs.topicKey} ${obs.what} ${obs.why} ${obs.learned}`.toLowerCase();
    const normalizedHaystack = haystack.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    let score = (obs.confidenceScore ?? 0.5) * 2;

    if (tokens.length > 0) {
      let hits = 0;
      for (const tok of tokens) {
        if (normalizedHaystack.includes(tok)) {
          hits += 1;
          if (obs.topicKey.toLowerCase().includes(tok)) score += 3;
          else score += 1.5;
        }
      }
      if (hits === 0) score *= 0.25;
    }

    return {
      source: 'LOCAL_SQLITE' as const,
      topicKey: obs.topicKey,
      type: obs.type,
      what: obs.what,
      why: obs.why,
      learned: obs.learned,
      score: Number(score.toFixed(2)),
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(1, limit));
}

export async function searchHybridEngramMemory(
  db: P2PDatabaseService,
  query: string,
  limit = 6,
): Promise<HybridEngramMatch[]> {
  const localObs = db.listEngramObservations({ status: 'active' }, 100);
  const localRanked = rankLocalEngramObservations(localObs, query, limit);

  // Optional federated `engram mcp --tools=agent` enrichment (never blocks or breaks offline)
  const federatedTools = mcpFederationClient.listFederatedToolDescriptors();
  const engramSearchTool = federatedTools.find(
    (t) => t.name.endsWith('.mem_search') && t.serverIds.some((s) => s.includes('engram')),
  );

  if (!engramSearchTool) {
    return localRanked;
  }

  try {
    const res = await mcpFederationClient.callFederatedTool(
      engramSearchTool.name,
      {
        query: query.slice(0, 120),
        limit: 3,
        project: 'proyecto-p2p',
      },
      'HybridEngram',
    );
    if (!res.ok || !res.result) {
      return localRanked;
    }

    const rawText = typeof res.result === 'string' ? res.result : JSON.stringify(res.result);
    if (rawText.length > 10 && !rawText.includes('No memories found')) {
      return [
        ...localRanked.slice(0, Math.max(1, limit - 1)),
        {
          source: 'ENGRAM_MCP_FEDERATED',
          topicKey: 'engram/federated-recall',
          type: 'discovery',
          what: rawText.slice(0, 320),
          score: 5.0,
        },
      ];
    }
  } catch {
    // Fail-open to local SQLite memory
  }

  return localRanked;
}
