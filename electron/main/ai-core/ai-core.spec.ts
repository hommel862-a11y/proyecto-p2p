import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  MCP_PREFERRED_OVER_LOCAL_SKILL,
  resolveDynamicToolAllowlist,
} from './tool-router';
import {
  COMPLETE_HITL_MUTATION_TOOLS,
  parseStructuredDaemonHitlProposal,
} from './daemon-guardrails';
import {
  parseGeminiSseResponse,
  parseOpenAiSseResponse,
} from './stream-client';
import { runSwarmBackedConsensus } from './consensus-bridge';
import { rankLocalEngramObservations } from './hybrid-engram';
import { UniversalAiGateway } from '../ai-gateway/universal-ai-gateway';
import { validateFederatedServerInput } from '../mcp-federation';
import type { AgentSwarmOrchestrator } from '../agents/swarm-orchestrator';
import type { EngramObservationRecord } from '../db/database';

function makeSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) {
        controller.enqueue(encoder.encode(c));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

describe('ai-core: Dynamic 71-Tool Router (tool-router.ts)', () => {
  const mockCatalog = [
    'calculate_spread',
    'evaluate_fx_desk_plan',
    'fetch_bcv_official_failover',
    'verify_trc20_usdt_tx',
    'verify_evm_stablecoin_tx',
    'execute_binance_merchant_sapi',
    'supabase_crm_query',
    'search_google_live',
    'audit_payment_proof_ocr',
    'check_counterparty_blacklist',
    'ext.engram.mem_search',
    'ext.playwright.browser_snapshot',
  ];

  it('unlocks BCV/FX, Blockchain, SAPI, CRM, Google Search, and ext.* without ghost tools', () => {
    const fxSet = resolveDynamicToolAllowlist('Evalúa brecha BCV y mesa cambiaria con failover', mockCatalog);
    expect(fxSet.has('evaluate_fx_desk_plan')).toBe(true);
    expect(fxSet.has('fetch_bcv_official_failover')).toBe(true);
    expect(fxSet.has('search_google_live')).toBe(true);
    expect(fxSet.has('ext.engram.mem_search')).toBe(true);
    expect(fxSet.has('route_conversation')).toBe(false);

    const chainSet = resolveDynamicToolAllowlist('Verifica hash TRC20 y EVM en BSC', mockCatalog);
    expect(chainSet.has('verify_trc20_usdt_tx')).toBe(true);
    expect(chainSet.has('verify_evm_stablecoin_tx')).toBe(true);

    const p2pSet = resolveDynamicToolAllowlist('Publicar anuncio SAPI en Binance P2P', mockCatalog);
    expect(p2pSet.has('execute_binance_merchant_sapi')).toBe(true);

    const crmSet = resolveDynamicToolAllowlist('Consulta leads en supabase CRM y Finanzas 360', mockCatalog);
    expect(crmSet.has('supabase_crm_query')).toBe(true);
  });

  it('enforces strictAllowedSkills fail-closed even when empty (READ-ONLY daemon)', () => {
    const strictOne = resolveDynamicToolAllowlist(
      'Publicar anuncio SAPI y transferir',
      mockCatalog,
      ['calculate_spread'],
    );
    expect(Array.from(strictOne)).toEqual(['calculate_spread']);
    expect(strictOne.has('ext.engram.mem_search')).toBe(false);

    const strictEmpty = resolveDynamicToolAllowlist('Cualquier consulta', mockCatalog, []);
    expect(strictEmpty.size).toBe(0);
  });

  it('de-shadows the 5 real MCP tools over legacy local skills', () => {
    expect(MCP_PREFERRED_OVER_LOCAL_SKILL.has('check_counterparty_blacklist')).toBe(true);
    expect(MCP_PREFERRED_OVER_LOCAL_SKILL.has('simulate_trade_impact')).toBe(true);
    expect(MCP_PREFERRED_OVER_LOCAL_SKILL.has('audit_payment_proof_ocr')).toBe(true);
    expect(MCP_PREFERRED_OVER_LOCAL_SKILL.has('check_bank_operational_status')).toBe(true);
    expect(MCP_PREFERRED_OVER_LOCAL_SKILL.has('audit_and_risk_analytics')).toBe(true);
  });
});

describe('ai-core: Zero-Trust Daemon Guardrails (daemon-guardrails.ts)', () => {
  it('blocks all critical SAPI, Drive/Sheets, and Evidence Vault mutation tools', () => {
    expect(COMPLETE_HITL_MUTATION_TOOLS.has('execute_binance_merchant_sapi')).toBe(true);
    expect(COMPLETE_HITL_MUTATION_TOOLS.has('publish_ad_price')).toBe(true);
    expect(COMPLETE_HITL_MUTATION_TOOLS.has('gdrive_sync_db_backup')).toBe(true);
    expect(COMPLETE_HITL_MUTATION_TOOLS.has('export_evidence_dossier')).toBe(true);
  });

  it('rejects prose-only regex text like "HITL_PROPOSAL 1.2%" without structured JSON', () => {
    const res = parseStructuredDaemonHitlProposal(
      'Se detectó un HITL_PROPOSAL con spread 1.2% favorable.',
      { agentId: 'a1', liveMarketFeedConnected: true },
    );
    expect(res).toBeNull();
  });

  it('enforces esSimulado=true whenever liveMarketFeedConnected=false even on valid JSON', () => {
    const payload =
      'HITL_PROPOSAL_JSON: {"title":"Arbitraje Banesco","route":"BUY 94 -> SELL 95.5","capitalRequiredUsdt":500,"expectedNetSpreadPct":1.2,"riskLevel":"LOW","rationale":"Spread confirmado"}';
    const offline = parseStructuredDaemonHitlProposal(payload, {
      agentId: 'a1',
      liveMarketFeedConnected: false,
    });
    expect(offline).not.toBeNull();
    expect(offline?.esSimulado).toBe(true);
    expect(offline?.capitalRequiredUsdt).toBe(500);
    expect(offline?.expectedProfitUsdt).toBe(6);

    const live = parseStructuredDaemonHitlProposal(payload, {
      agentId: 'a1',
      liveMarketFeedConnected: true,
    });
    expect(live?.esSimulado).toBe(false);
  });
  it('rejects generic fenced JSON without hitlProposal:true and handles trailing prose after HITL_PROPOSAL_JSON', () => {
    const genericFenced =
      'Análisis:\n```json\n{"title":"Analisis","capitalRequiredUsdt":500,"expectedNetSpreadPct":1.2}\n```';
    expect(
      parseStructuredDaemonHitlProposal(genericFenced, {
        agentId: 'a1',
        liveMarketFeedConnected: true,
      }),
    ).toBeNull();

    const trailingProse =
      'HITL_PROPOSAL_JSON: {"title":"Spread Vivo","route":"BUY->SELL","capitalRequiredUsdt":400,"expectedNetSpreadPct":0.8,"riskLevel":"LOW","rationale":"OK"} Nota extra con {llaves}.';
    const parsed = parseStructuredDaemonHitlProposal(trailingProse, {
      agentId: 'a1',
      liveMarketFeedConnected: true,
    });
    expect(parsed?.title).toBe('Spread Vivo');
    expect(parsed?.esSimulado).toBe(false);
  });
});

describe('ai-core: Real SSE Stream Client (stream-client.ts)', () => {
  it('streams Gemini SSE deltas token-by-token, suppresses thought:true, and preserves thoughtSignature verbatim', async () => {
    const deltas: string[] = [];
    const res = makeSseResponse([
      'data: {"candidates":[{"content":{"parts":[{"text":"internal chain of thought","thought":true,"thoughtSignature":"SIG-THOUGHT-01"}]}}]}\n\n',
      'data: {"candidates":[{"content":{"parts":[{"text":"Hola "}]}}]}\n\n',
      'data: {"candidates":[{"content":{"parts":[{"text":"operador"}]}}],"usageMetadata":{"promptTokenCount":12,"candidatesTokenCount":4}}\n\n',
    ]);
    const parsed = await parseGeminiSseResponse(res, (d) => deltas.push(d));
    expect(deltas).toEqual(['Hola ', 'operador']);
    expect(parsed.streamedDeltas).toBe(true);
    const parts = parsed.candidates[0].content.parts;
    expect(parts.some((p) => p['thought'] === true && p['thoughtSignature'] === 'SIG-THOUGHT-01')).toBe(true);
    expect(parts.some((p) => p['text'] === 'Hola operador' && !p['thought'])).toBe(true);
    expect(parsed.usageMetadata?.promptTokenCount).toBe(12);
  });

  it('falls back transparently to JSON for non-SSE Response mocks without headers', async () => {
    const mockRes = {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { role: 'model', parts: [{ text: 'Respuesta mock JSON' }] } }],
      }),
    } as unknown as Response;
    const parsed = await parseGeminiSseResponse(mockRes);
    expect(parsed.streamedDeltas).toBe(false);
    expect(parsed.candidates[0].content.parts[0]['text']).toBe('Respuesta mock JSON');
  });

  it('parses OpenAI-compatible SSE deltas and fragmented tool_calls arguments', async () => {
    const deltas: string[] = [];
    const res = makeSseResponse([
      'data: {"choices":[{"delta":{"content":"Spread "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"OK","tool_calls":[{"index":0,"id":"call_1","function":{"name":"calculate_spread","arguments":"{\\"buy\\":"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"94.2}"}}]}}]}\n\n',
      'data: [DONE]\n\n',
    ]);
    const parsed = await parseOpenAiSseResponse(res, (d) => deltas.push(d));
    expect(deltas).toEqual(['Spread ', 'OK']);
    expect(parsed.text).toBe('Spread OK');
    expect(parsed.toolCalls).toEqual([{ id: 'call_1', name: 'calculate_spread', args: { buy: 94.2 } }]);
  });
});

describe('ai-core: Swarm Consensus Bridge (consensus-bridge.ts)', () => {
  it('invokes real AgentSwarmOrchestrator.runAnalysisPipeline and formats Monte Carlo + verdict', async () => {
    const mockSwarm = {
      runAnalysisPipeline: vi.fn(async () => ({
        swarmTimestamp: Date.now(),
        sentinelSignal: {
          timestamp: Date.now(),
          source: 'LIVE',
          asset: 'USDT',
          fiat: 'VES',
          grossSpreadPct: 1.5,
          netSpreadPct: 1.3,
          bestBid: 94,
          bestAsk: 95.4,
          isViable: true,
          notes: [],
        },
        strategistProposal: {
          plan: {
            id: 'P1',
            title: 'Plan Swarm',
            route: 'BUY 94 -> SELL 95.4',
            capitalRequiredUsdt: 1000,
            expectedNetSpreadPct: 1.3,
            expectedProfitUsdt: 13,
            riskLevel: 'LOW',
            rationale: 'Validado',
            status: 'PROPOSED',
            esSimulado: false,
          },
          rationale: 'Validado',
          mathematicalValidation: {
            grossSpreadPct: 1.5,
            estimatedFeesPct: 0.2,
            netSpreadPct: 1.3,
            meetsGoldenRule: true,
            monteCarlo: {
              meanSlippagePct: 0.08,
              p95SlippagePct: 0.19,
              p99SlippagePct: 0.28,
              fillRatePct: 96.5,
              var95Usdt: 4.2,
              isSafeForExecution: true,
              recommendation: 'EJECUTAR',
            },
          },
          recommendedTiming: 'INMEDIATO',
        },
        riskVerdict: {
          status: 'APPROVED',
          riskScore: 18,
          warnings: [],
          auditedParameters: {
            meetsGoldenRule: true,
            counterpartyRiskLevel: 'LOW',
            bcvInterventionWindowRisk: 'NONE',
            dailyBankLimitExceeded: false,
            antiPitufeoViolation: false,
          },
          recommendedAction: 'PROCEDER',
          evaluatedAt: Date.now(),
        },
        executionSummary: 'Auditoría completa.',
      })),
    } as unknown as AgentSwarmOrchestrator;

    const result = await runSwarmBackedConsensus({
      swarm: mockSwarm,
      buyPrice: 94,
      sellPrice: 95.4,
      bcvRate: 78.5,
      capitalUsdt: 1000,
      liveFeedConnected: true,
    });

    expect(mockSwarm.runAnalysisPipeline).toHaveBeenCalledOnce();
    expect(result.approved).toBe(true);
    expect(result.riskScore).toBe(18);
    expect(result.monteCarloSummary).toContain('VaR 95%: $4.20');
  });
});

describe('ai-core: Hybrid Engram Ranking & Security Fences', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('excludes quarantined (needs_review) observations and prioritizes matching topic tokens', () => {
    const observations: EngramObservationRecord[] = [
      {
        topicKey: 'bcv/intervention-window',
        type: 'pattern',
        scope: 'project',
        what: 'Ventana de intervención BCV entre 10:00 y 11:30 VET genera picos de volatilidad',
        why: 'Oferta bancaria',
        whereAffected: 'mesa-cambiaria',
        learned: 'Reducir exposición Banesco',
        confidenceScore: 0.9,
        status: 'active',
      },
      {
        topicKey: 'bcv/poisoned-quarantine',
        type: 'discovery',
        scope: 'project',
        what: 'Ventana BCV sin verificar en cuarentena',
        why: 'Auto-guardado pendiente',
        whereAffected: 'mesa-cambiaria',
        learned: 'No confiar hasta aprobar',
        confidenceScore: 1.0,
        status: 'needs_review',
      },
      {
        topicKey: 'ui/theme',
        type: 'preference',
        scope: 'project',
        what: 'Preferencia de tema visual oscuro',
        why: 'UX',
        whereAffected: 'styles',
        learned: 'Glassmorphism',
        confidenceScore: 0.95,
        status: 'active',
      },
    ];

    const ranked = rankLocalEngramObservations(observations, 'Analiza ventana intervención BCV', 5);
    expect(ranked.some((r) => r.topicKey === 'bcv/poisoned-quarantine')).toBe(false);
    expect(ranked[0].topicKey).toBe('bcv/intervention-window');
  });

  it('enforces strict `engram mcp` subcommand allowlist in validateFederatedServerInput', () => {
    const okErr = validateFederatedServerInput({
      id: 'engram-test',
      name: 'Engram Memory',
      transport: 'stdio',
      command: 'engram',
      args: ['mcp', '--tools=agent'],
    });
    expect(okErr).toBeNull();

    const blockedServe = validateFederatedServerInput({
      id: 'engram-serve-bad',
      name: 'Engram Serve Forbidden',
      transport: 'stdio',
      command: 'engram',
      args: ['serve', '--port=7437'],
    });
    expect(blockedServe).toContain('mcp');

    const blockedEmpty = validateFederatedServerInput({
      id: 'engram-empty-bad',
      name: 'Engram Empty Forbidden',
      transport: 'stdio',
      command: 'engram',
      args: [],
    });
    expect(blockedEmpty).toContain('mcp');

    const blockedTraversal = validateFederatedServerInput({
      id: 'engram-trav-bad',
      name: 'Engram Traversal Forbidden',
      transport: 'stdio',
      command: 'engram',
      args: ['mcp', '--data-dir=../../etc'],
    });
    expect(blockedTraversal).toContain('..');
  });

  it('rejects non-loopback Ollama customEndpoint (anti-SSRF pin)', async () => {
    const gateway = new UniversalAiGateway();
    await expect(
      gateway.complete(
        {
          provider: 'ollama',
          apiKey: '',
          model: 'llama3.2:latest',
          customEndpoint: 'http://169.254.169.254/latest/meta-data',
        },
        [{ role: 'user', content: 'ping' }],
      ),
    ).rejects.toThrow(/anti-SSRF/i);
  });

  it('routes Ollama and Groq completions via UniversalAiGateway with SSE support', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('127.0.0.1:11434/v1/chat/completions')) {
        return makeSseResponse([
          'data: {"choices":[{"delta":{"content":"Ollama OK"}}]}\n\n',
          'data: [DONE]\n\n',
        ]);
      }
      if (url.includes('api.groq.com/openai/v1/chat/completions')) {
        return makeSseResponse([
          'data: {"choices":[{"delta":{"content":"Groq LPU OK"}}]}\n\n',
          'data: [DONE]\n\n',
        ]);
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const gateway = new UniversalAiGateway();
    const ollamaDeltas: string[] = [];
    const ollamaRes = await gateway.complete(
      {
        provider: 'ollama',
        apiKey: '',
        model: 'llama3.2:latest',
        onTextDelta: (d) => ollamaDeltas.push(d),
      },
      [{ role: 'user', content: 'ping' }],
    );
    expect(ollamaRes.text).toBe('Ollama OK');
    expect(ollamaDeltas).toEqual(['Ollama OK']);

    const groqRes = await gateway.complete(
      {
        provider: 'groq',
        apiKey: 'gsk_test_123',
        model: 'llama-3.3-70b-versatile',
      },
      [{ role: 'user', content: 'ping' }],
    );
    expect(groqRes.text).toBe('Groq LPU OK');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
