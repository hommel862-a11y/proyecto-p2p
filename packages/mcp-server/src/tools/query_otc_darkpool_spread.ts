import {
  aggregateDarkPoolOpportunities,
  type MarketVenueQuote,
} from '../core/index.js';
import {
  QueryOtcDarkpoolSpreadInputSchema,
  type QueryOtcDarkpoolSpreadInput,
} from '../schemas/index.js';

export const queryOtcDarkpoolSpreadTool = {
  name: 'query_otc_darkpool_spread',
  description:
    'Agrega y compara spreads y profundidad de liquidez entre exchanges digitales (Binance, Bybit) y mesas OTC / taquillas de efectivo a partir de cotizaciones reales suministradas (fail-closed sin cotizaciones).',
  truthfulness: 'FAIL_CLOSED' as const,
  inputSchema: QueryOtcDarkpoolSpreadInputSchema,
  execute: (input: QueryOtcDarkpoolSpreadInput) => {
    const quotes = (input.quotes as MarketVenueQuote[]) || [];
    const volumeUsd = input.volumeUsd ?? 10000;
    const minNetSpreadPct = input.minNetSpreadPct ?? 1.2;

    if (quotes.length === 0) {
      return {
        success: false,
        status: 'UNAVAILABLE_NO_LIVE_QUOTES' as const,
        actionable: false,
        volumeTestedUsd: volumeUsd,
        routesFoundCount: 0,
        routes: [],
        reason:
          'No se suministraron cotizaciones reales de venues OTC/exchanges. Se omite cualquier tasa sintética (fail-closed).',
        evaluatedAt: new Date().toISOString(),
      };
    }

    const routes = aggregateDarkPoolOpportunities(quotes, {
      capitalUsd: volumeUsd,
      minNetSpreadPct,
    });

    return {
      success: true,
      status: 'EVALUATED' as const,
      actionable: routes.length > 0,
      volumeTestedUsd: volumeUsd,
      routesFoundCount: routes.length,
      routes,
      evaluatedAt: new Date().toISOString(),
    };
  },
};
