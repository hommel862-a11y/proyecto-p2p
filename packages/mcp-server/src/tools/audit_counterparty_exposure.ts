import { auditHistoricalCounterpartyRisk, type RealCounterpartyTradeInput } from '../core/index.js';
import { getMcpRuntimeBridge } from '../runtime-bridge.js';
import {
  AuditCounterpartyExposureInputSchema,
  type AuditCounterpartyExposureInput,
} from '../schemas/index.js';

export const auditCounterpartyExposureTool = {
  name: 'audit_counterparty_exposure',
  description:
    'Audita la concentración de volumen por contrapartes reales desde el ledger SQLite WAL o payload provisto, cruzando la Lista Negra local. Fail-closed (UNVERIFIED_NO_COUNTERPARTY_LEDGER) si no hay registros reales.',
  truthfulness: 'BRIDGE' as const,
  inputSchema: AuditCounterpartyExposureInputSchema,
  execute: (input: AuditCounterpartyExposureInput) => {
    const bridge = getMcpRuntimeBridge();
    let realOps: RealCounterpartyTradeInput[] = [];

    if (Array.isArray(input.operations) && input.operations.length > 0) {
      realOps = input.operations.map((op) => ({
        counterparty: op.counterparty,
        usdtAmount: op.usdtAmount,
        disputed: op.disputed,
        titularMismatch: op.titularMismatch,
      }));
    } else if (bridge?.listOperations) {
      const dbOps = bridge.listOperations(Math.max(10, input.historicalTradesCount || 200)) as Array<
        Record<string, unknown>
      >;
      for (const row of dbOps) {
        const alias = String(row['counterparty'] ?? row['counterpartyName'] ?? '').trim();
        const usdt = Number(row['cryptoAmount'] ?? row['usdtAmount'] ?? 0);
        if (alias && Number.isFinite(usdt) && usdt > 0) {
          realOps.push({
            counterparty: alias,
            usdtAmount: usdt,
            disputed: String(row['status'] ?? '').toUpperCase() === 'DISPUTED',
          });
        }
      }
    }

    // Cross-check unique counterparties against local SQLite blacklist when bridge is present
    if (bridge?.findBlacklistMatches && realOps.length > 0) {
      const cache = new Map<string, boolean>();
      for (const op of realOps) {
        const key = op.counterparty.trim().toLowerCase();
        if (!cache.has(key)) {
          const matches = bridge.findBlacklistMatches({
            binanceAlias: op.counterparty.trim(),
            alias: op.counterparty.trim(),
          });
          cache.set(key, Array.isArray(matches) && matches.length > 0);
        }
        if (cache.get(key)) {
          op.blacklisted = true;
        }
      }
    }

    const result = auditHistoricalCounterpartyRisk({
      counterpartyAlias: input.counterpartyAlias,
      historicalTradesCount: input.historicalTradesCount,
      disputeThresholdPct: input.disputeThresholdPct,
      maxConcentrationPct: input.maxConcentrationPct,
      operations: realOps,
    });

    const isUnverified = result.complianceVerdict === 'UNVERIFIED_NO_COUNTERPARTY_LEDGER';
    return {
      totalTradesAudited: result.totalTradesAudited,
      uniqueCounterpartiesCount: result.uniqueCounterpartiesCount,
      counterpartyRiskScore: result.counterpartyRiskScore,
      concentration: result.concentration,
      flaggedCounterpartiesCount: isUnverified ? null : result.flaggedCounterparties.length,
      flaggedCounterparties: result.flaggedCounterparties,
      complianceVerdict: result.complianceVerdict,
      unavailableReason: result.unavailableReason,
      recommendations: result.recommendations,
      isSafeForInstitutionalTrading: isUnverified
        ? null
        : result.complianceVerdict === 'APPROVED_FOR_TRADING',
    };
  },
};
