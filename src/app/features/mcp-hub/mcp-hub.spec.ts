import { describe, it, expect, beforeEach } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { McpHub, PAYLOAD_SAMPLES } from './mcp-hub';
import { McpService, FALLBACK_MCP_SERVERS } from '../../core/mcp.service';
import { simulateMcpTool } from '../../core/mcp/mcp-fallbacks';

describe('McpHub Component', () => {
  let fixture: ComponentFixture<McpHub>;
  let component: McpHub;
  let service: McpService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [McpHub],
      providers: [McpService],
    }).compileComponents();

    fixture = TestBed.createComponent(McpHub);
    component = fixture.componentInstance;
    service = TestBed.inject(McpService);
    fixture.detectChanges();
  });

  it('should initialize with servers tab active by default', () => {
    expect(component.activeTab()).toBe('servers');
    expect(component.selectedCategory()).toBe('all');
  });

  it('should list all 14 registered MCP servers and 72 unique tools', () => {
    expect(FALLBACK_MCP_SERVERS.length).toBe(14);
    expect(component.filteredServers().length).toBe(14);
    expect(service.totalToolsCount()).toBe(72);
    expect(component.allTools().length).toBe(72);
  });

  it('should filter servers by category', () => {
    component.setCategory('tasas');
    expect(component.selectedCategory()).toBe('tasas');
    const filtered = component.filteredServers();
    expect(filtered.every((s) => s.category === 'tasas')).toBe(true);
  });

  it('should select tool and populate sample payload', () => {
    component.selectTool({ name: 'calculate_spread', description: 'desc' });
    expect(component.selectedTool()?.name).toBe('calculate_spread');
    expect(component.toolArgsJson()).toContain('buyPrice');
  });

  it('should execute tool in sandbox and return result', async () => {
    component.selectTool({ name: 'calculate_spread', description: 'desc' });
    await component.runToolTest();
    expect(component.testExecutionResult()).toBeTruthy();
    expect(component.testExecutionResult()?.success).toBe(true);
  });

  it('should generate valid JSON configuration snippet for Antigravity and Claude', () => {
    const antigravityCfg = service.generateConfigSnippet('antigravity');
    const claudeCfg = service.generateConfigSnippet('claude');

    expect(JSON.parse(antigravityCfg).mcpServers['p2p-decisor']).toBeDefined();
    expect(JSON.parse(claudeCfg).mcpServers['p2p-decisor']).toBeDefined();
  });

  it('should test new high-impact tools in sandbox cleanly', async () => {
    component.selectTool({ name: 'screen_wallet_address', description: 'AML check' });
    await component.runToolTest();
    expect(component.testExecutionResult()?.success).toBe(true);
    expect((component.testExecutionResult()?.result as any)?.riskLevel).toBe(
      'UNVERIFIED_OFFLINE',
    );

    component.selectTool({ name: 'fetch_cross_exchange_spread', description: 'Arbitrage' });
    await component.runToolTest();
    expect(component.testExecutionResult()?.success).toBe(true);
    expect(
      (component.testExecutionResult()?.result as any)?.crossArbitrageOpportunity,
    ).toBeDefined();

    component.selectTool({ name: 'compile_dispute_dossier', description: 'Dossier' });
    await component.runToolTest();
    expect(component.testExecutionResult()?.success).toBe(true);
    expect((component.testExecutionResult()?.result as any)?.dossierStatus).toBe(
      'DOSSIER_COMPILED_READY_FOR_SUBMISSION',
    );
  });

  it('calls real window.electron.copilot.sendMessage in runCopilotStrategy and reports honest unavailable state without bridge', async () => {
    const f = TestBed.createComponent(McpHub);
    const comp = f.componentInstance;
    const origElectron = (window as any).electron;

    // 1. Offline web mode (no Electron bridge) -> never fabricates 84.85 VES or +$64.50
    (window as any).electron = undefined;
    await comp.runCopilotStrategy();
    expect(comp.copilotMemoResult()?.marketRegime).toBe('SIN_PUENTE_ELECTRON_IPC');
    expect(JSON.stringify(comp.copilotMemoResult())).not.toContain('84.85');

    // 2. Real Electron IPC bridge
    (window as any).electron = {
      copilot: {
        sendMessage: async ({ prompt }: { prompt: string }) => ({
          reply: `Respuesta real para: ${prompt}`,
          provenance: { source: 'gemini', model: 'gemini-3.8-flash', liveMarketFeedConnected: true },
          toolTraces: [{ step: 1, toolName: 'calculate_spread', argsSummary: '{}', durationMs: 12, status: 'ok', provenance: 'LIVE' }],
        }),
      },
    };
    try {
      await comp.runCopilotStrategy();
      expect(comp.copilotMemoResult()?.marketRegime).toContain('EN VIVO');
      expect(comp.copilotMemoResult()?.actionPlan[0]).toContain('Respuesta real para:');
    } finally {
      (window as any).electron = origElectron;
    }
  });

  it('filters playground tools by search query and truthfulness badge', () => {
    component.toolSearchQuery.set('calculate_spread');
    expect(component.filteredTools().some((t) => t.name === 'calculate_spread')).toBe(true);
    expect(component.filteredTools().every((t) => t.name.includes('calculate_spread') || t.description.toLowerCase().includes('calculate_spread'))).toBe(true);

    component.toolSearchQuery.set('');
    component.truthfulnessFilter.set('CALC');
    expect(component.filteredTools().every((t) => t.truthfulness === 'CALC')).toBe(true);
  });

  it('exposes the 6 high-value P0/P1/P2 external MCP connectors and supports toggling', async () => {
    const connectors = service.connectors();
    expect(connectors.length).toBe(6);
    expect(connectors.map((c) => c.id)).toContain('sqlite-native-bridge');
    expect(connectors.map((c) => c.id)).toContain('trongrid-usdt-blockchain');

    await component.onToggleConnector('trongrid-usdt-blockchain', false);
    expect(service.connectors().find((c) => c.id === 'trongrid-usdt-blockchain')?.enabled).toBe(false);
  });

  it('generates dynamic IDE and SSE config snippets without hardcoded developer paths', () => {
    const antigravityCfg = service.generateConfigSnippet('antigravity');
    expect(antigravityCfg).not.toContain('E:/05_Proyectos');
    const sseCfg = service.generateConfigSnippet('sse');
    expect(JSON.parse(sseCfg).mcpServers['p2p-decisor-sse'].url).toContain('/sse');
    expect(JSON.parse(sseCfg).mcpServers['p2p-decisor-sse'].headers['X-P2P-Bridge-Token']).toBeDefined();
  });

  it('provides schema-aligned PAYLOAD_SAMPLES for every unique tool in the 72-tool catalog', () => {
    const uniqueTools = new Set<string>();
    for (const srv of FALLBACK_MCP_SERVERS) {
      for (const tool of srv.tools) {
        uniqueTools.add(tool.name);
      }
    }
    expect(uniqueTools.size).toBe(72);

    const missing = [...uniqueTools].filter((name) => !(name in PAYLOAD_SAMPLES));
    expect(missing).toEqual([]);
  });

  it('executes fail-closed simulation handlers cleanly for newly integrated FX, F360, and bridge tools', () => {
    // 1. Missing FX rates stays fail-closed (never invents 685/815/60)
    const fxUnavailable = simulateMcpTool('evaluate_fx_desk_plan', {}, 5);
    expect(fxUnavailable['rateStatus']).toBe('UNAVAILABLE_NO_LIVE_SOURCE');
    expect(fxUnavailable['actionable']).toBe(false);

    // 2. Valid FX rates computes 14-bank Mesa BCV plan deterministically
    const fxPlan = simulateMcpTool(
      'evaluate_fx_desk_plan',
      { bcvOfficialRateVes: 105.4, p2pSellRateVes: 114.2, capitalVes: 500000 },
      5,
    );
    expect(fxPlan['totalBanksEvaluated']).toBe(14);
    expect(fxPlan['plan']).toBeTruthy();

    // 3. Finanzas 360 deterministic handlers
    const cashea = simulateMcpTool(
      'f360_analyze_cashea_capacity',
      { productPriceUsd: 400, level: 3, creditLimitUsd: 600, usedCreditUsd: 120 },
      5,
    );
    expect(cashea['initialPaymentUsd']).toBe(160);
    expect(cashea['financedAmountUsd']).toBe(240);
    expect(cashea['withinCreditLimit']).toBe(true);

    // 4. Native bridges fail closed in browser fallback
    const sqlite = simulateMcpTool('sqlite_query_ledger', { limit: 10 }, 5);
    expect(sqlite['status']).toBe('UNAVAILABLE_NO_SQLITE_BRIDGE');
    expect(sqlite['actionable']).toBe(false);

    const tron = simulateMcpTool('verify_trc20_usdt_tx', { txHash: '0'.repeat(64) }, 5);
    expect(tron['verified']).toBe(false);
    expect(tron['status']).toBe('UNVERIFIED_NO_LIVE_RPC');
    expect(tron['actionable']).toBe(false);
  });
});
