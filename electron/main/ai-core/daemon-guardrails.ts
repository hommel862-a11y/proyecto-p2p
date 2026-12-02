/**
 * Zero-Trust Daemon Guardrails (`ai-core/daemon-guardrails.ts`).
 * Enforces strict READ-ONLY tool filtering for background `daemon_tick` runs and
 * replaces unsafe regex HITL plan synthesis with structured JSON validation +
 * mandatory live-feed provenance gating.
 */

export const COMPLETE_HITL_MUTATION_TOOLS: ReadonlySet<string> = new Set([
  'publish_ad_price',
  'toggle_ad_status',
  'execute_binance_merchant_sapi',
  'trigger_killswitch',
  'dispatch_order_instructions',
  'register_blacklisted_entity',
  'add_operation_entry',
  'execute_browser_operator_task',
  'send_whatsapp_template',
  'book_appointment',
  'create_or_submit_quote',
  'transition_pipeline_stage',
  'update_lead_bant_and_profile',
  'send_multichannel_alert',
  'gdrive_backup_receipt',
  'gsheets_sync_trade',
  'gdrive_sync_db_backup',
  'export_evidence_dossier',
  'process_remote_sentinel_command',
]);

function extractBalancedJsonObject(text: string, startBraceIndex: number): string | null {
  if (text[startBraceIndex] !== '{') return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startBraceIndex; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return text.slice(startBraceIndex, i + 1);
      }
    }
  }
  return null;
}

export interface ParsedDaemonHitlProposal {
  title: string;
  route: string;
  asset: string;
  fiat: string;
  capitalRequiredUsdt: number;
  expectedNetSpreadPct: number;
  expectedProfitUsdt: number;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  rationale: string;
  esSimulado: boolean;
}

/**
 * Extracts and validates a structured HITL proposal from a daemon response.
 * Requires either an explicit `HITL_PROPOSAL_JSON: { ... }` payload OR a fenced
 * ```json { "hitlProposal": true, ... } ``` payload so prose regex scraping or
 * ordinary analytical JSON blocks can never fabricate `StrategyPlan` rows.
 *
 * `esSimulado` is strictly derived from `liveMarketFeedConnected`: never `false` without live feed.
 */
export function parseStructuredDaemonHitlProposal(
  responseOutput: string,
  meta: {
    agentId: string;
    agentName?: string;
    liveMarketFeedConnected: boolean;
  },
): ParsedDaemonHitlProposal | null {
  if (!responseOutput) return null;

  let jsonCandidate: string | null = null;
  let fromGenericFencedBlock = false;
  const inlineMarker = /HITL_PROPOSAL_JSON\s*:\s*/i.exec(responseOutput);
  if (inlineMarker) {
    const braceIdx = responseOutput.indexOf('{', inlineMarker.index + inlineMarker[0].length);
    if (braceIdx >= 0) {
      jsonCandidate = extractBalancedJsonObject(responseOutput, braceIdx);
    }
  }
  if (!jsonCandidate) {
    const fenced = /```json\s*([\s\S]*?)```/i.exec(responseOutput);
    if (fenced?.[1]) {
      jsonCandidate = fenced[1].trim();
      fromGenericFencedBlock = true;
    }
  }

  if (!jsonCandidate) return null;

  let parsed: Record<string, unknown>;
  try {
    const raw = JSON.parse(jsonCandidate);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    parsed = raw as Record<string, unknown>;
  } catch {
    return null;
  }

  if (fromGenericFencedBlock && parsed['hitlProposal'] !== true) {
    return null;
  }

  const spread = Number(parsed['expectedNetSpreadPct']);
  const capital = Number(parsed['capitalRequiredUsdt']);
  if (!Number.isFinite(spread) || spread <= 0 || spread > 50) return null;
  if (!Number.isFinite(capital) || capital <= 0 || capital > 1_000_000) return null;

  const riskRaw = String(parsed['riskLevel'] ?? 'MEDIUM').toUpperCase();
  const riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' =
    riskRaw === 'LOW' || riskRaw === 'HIGH' ? riskRaw : 'MEDIUM';

  const title =
    typeof parsed['title'] === 'string' && parsed['title'].trim().length >= 3
      ? parsed['title'].trim().slice(0, 120)
      : `[Daemon] ${meta.agentName ?? meta.agentId}`;

  const route =
    typeof parsed['route'] === 'string' && parsed['route'].trim().length >= 3
      ? parsed['route'].trim().slice(0, 160)
      : `Propuesta estructurada READ-ONLY (${meta.agentId})`;

  const rationale =
    typeof parsed['rationale'] === 'string' && parsed['rationale'].trim().length > 0
      ? parsed['rationale'].trim().slice(0, 500)
      : responseOutput.slice(0, 500);

  return {
    title,
    route,
    asset: typeof parsed['asset'] === 'string' ? parsed['asset'].trim().toUpperCase().slice(0, 12) : 'USDT',
    fiat: typeof parsed['fiat'] === 'string' ? parsed['fiat'].trim().toUpperCase().slice(0, 12) : 'VES',
    capitalRequiredUsdt: Number(capital.toFixed(2)),
    expectedNetSpreadPct: Number(spread.toFixed(3)),
    expectedProfitUsdt: Number(((capital * spread) / 100).toFixed(2)),
    riskLevel,
    rationale,
    // Fail-closed provenance: ONLY non-simulated when real live feed was verified on this tick
    esSimulado: !meta.liveMarketFeedConnected,
  };
}
