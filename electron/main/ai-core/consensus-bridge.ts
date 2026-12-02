/**
 * Swarm Consensus Bridge (`ai-core/consensus-bridge.ts`).
 * Connects `/evaluar` in `GeminiOrchestrator` directly to the real 4-agent quantitative
 * pipeline in `AgentSwarmOrchestrator` (Sentinel → CounterpartyGraph → Strategist +
 * Monte Carlo VaR → RiskGatekeeper) so consensus is never a disconnected stub.
 */

import type { AgentSwarmOrchestrator } from '../agents/swarm-orchestrator';
import type { SwarmAnalysisResult } from '../agents/types';

export interface SwarmConsensusInput {
  swarm: AgentSwarmOrchestrator;
  buyPrice: number;
  sellPrice: number;
  bcvRate?: number;
  capitalUsdt: number;
  liveFeedConnected: boolean;
  asset?: string;
  fiat?: string;
}

export interface SwarmConsensusFormattedResult {
  approved: boolean;
  verdictStatus: SwarmAnalysisResult['riskVerdict']['status'];
  riskScore: number;
  replyMarkdown: string;
  netSpreadPct: number;
  expectedProfitUsdt: number;
  monteCarloSummary?: string;
  swarmResult: SwarmAnalysisResult;
}

export async function runSwarmBackedConsensus(
  input: SwarmConsensusInput,
): Promise<SwarmConsensusFormattedResult> {
  const { swarm, buyPrice, sellPrice, bcvRate, capitalUsdt, liveFeedConnected, asset, fiat } = input;

  const swarmResult = await swarm.runAnalysisPipeline({
    asset: asset ?? 'USDT',
    fiat: fiat ?? 'VES',
    capitalUsdt,
    bestBid: buyPrice > 0 ? buyPrice : undefined,
    bestAsk: sellPrice > 0 ? sellPrice : undefined,
    bcvRate: bcvRate && bcvRate > 0 ? bcvRate : undefined,
    parallelRate: sellPrice > 0 ? sellPrice : undefined,
  });

  const verdict = swarmResult.riskVerdict;
  const approved = verdict.status !== 'VETOED';
  const math = swarmResult.strategistProposal?.mathematicalValidation;
  const netSpreadPct = Number(
    (math?.netSpreadPct ?? swarmResult.sentinelSignal.netSpreadPct ?? 0).toFixed(2),
  );
  const expectedProfitUsdt = Number(
    (
      swarmResult.strategistProposal?.plan.expectedProfitUsdt ??
      (capitalUsdt * Math.max(0, netSpreadPct)) / 100
    ).toFixed(2),
  );

  const mc = math?.monteCarlo;
  const monteCarloSummary = mc
    ? `VaR 95%: $${mc.var95Usdt.toFixed(2)} | Fill rate: ${mc.fillRatePct.toFixed(1)}% | Slippage p95: ${mc.p95SlippagePct.toFixed(2)}% | Seguro: ${mc.isSafeForExecution ? 'SÍ' : 'NO'}`
    : undefined;

  const lines: string[] = [
    `### Consenso Multi-Agente Real (\`/evaluar\` → AgentSwarmOrchestrator)`,
    '',
    `- **Veredicto Risk Gatekeeper:** ${approved ? '✅' : '⛔'} \`${verdict.status}\` (Score de riesgo: \`${verdict.riskScore}/100\`)`,
    `- **Proveniencia:** ${liveFeedConnected ? '🟢 LIVE ORDERBOOK' : '⚠️ SIN FEED EN VIVO (no ejecutable)'}`,
    `- **Par:** ${asset ?? 'USDT'}/${fiat ?? 'VES'} · Compra \`${buyPrice.toFixed(2)}\` · Venta \`${sellPrice.toFixed(2)}\` · Spread Neto: \`${netSpreadPct.toFixed(2)}%\``,
    `- **Capital evaluado:** \`$${capitalUsdt.toFixed(2)} USDT\` · Ganancia proyectada: \`$${expectedProfitUsdt.toFixed(2)} USDT\``,
  ];

  if (verdict.vetoReason) {
    lines.push(`- **Motivo de veto:** ${verdict.vetoReason}`);
  }
  if (verdict.warnings.length > 0) {
    lines.push(`- **Advertencias:** ${verdict.warnings.join(' | ')}`);
  }
  if (monteCarloSummary) {
    lines.push(`- **Simulación Monte Carlo:** ${monteCarloSummary}`);
  }
  if (swarmResult.executionSummary) {
    lines.push('', swarmResult.executionSummary);
  }

  return {
    approved,
    verdictStatus: verdict.status,
    riskScore: verdict.riskScore,
    replyMarkdown: lines.join('\n'),
    netSpreadPct,
    expectedProfitUsdt,
    monteCarloSummary,
    swarmResult,
  };
}
