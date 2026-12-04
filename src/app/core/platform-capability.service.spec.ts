import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { PlatformCapabilityService, DESKTOP_ONLY_ROUTES } from './platform-capability.service';
import { VoiceDictationService } from './voice-dictation.service';

describe('PlatformCapabilityService & Universal Voice Dictation', () => {
  let platform: PlatformCapabilityService;
  let voice: VoiceDictationService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    platform = TestBed.inject(PlatformCapabilityService);
    voice = TestBed.inject(VoiceDictationService);
  });

  it('blocks the 6 desktop-only routes on mobile while allowing core field ops routes', () => {
    for (const deadRoute of DESKTOP_ONLY_ROUTES) {
      expect(platform.isRouteAllowedOnMobile(deadRoute)).toBe(false);
    }
    expect(platform.isRouteAllowedOnMobile('/dashboard')).toBe(true);
    expect(platform.isRouteAllowedOnMobile('/spread')).toBe(true);
    expect(platform.isRouteAllowedOnMobile('/log')).toBe(true);
    expect(platform.isRouteAllowedOnMobile('/remittances')).toBe(true);
    expect(platform.isRouteAllowedOnMobile('/finanzas-360')).toBe(true);
  });

  it('classifies spoken intents across Finanzas 360, P2P Ledger, and Remesas', () => {
    expect(voice.classifyVoiceIntent('Gasté 35 dólares en gasolina sin ticket')).toBe('finance360');
    expect(voice.classifyVoiceIntent('Pagué nómina a María 200 dólares en efectivo')).toBe('finance360');
    expect(voice.classifyVoiceIntent('Compré 500 USDT a 98.20 por Banesco')).toBe('p2p');
    expect(voice.classifyVoiceIntent('Cotiza una remesa de 200 dólares a bolívares')).toBe('remittance');
  });

  it('parses sinTicket flag and payroll beneficiary name cleanly for Finanzas 360', () => {
    const gas = voice.parseFinance360Command(
      'Gasté 35 dólares en gasolina por pago móvil sin ticket',
    );
    expect(gas.pillar).toBe('expense');
    expect(gas.amount).toBe(35);
    expect(gas.currency).toBe('USD');
    expect(gas.expenseCategory).toBe('transport');
    expect(gas.sinTicket).toBe(true);
    expect(gas.feeRatePct).toBe(0.3);

    const payroll = voice.parseFinance360Command(
      'Pagué nómina a María 200 dólares en efectivo sin recibo',
    );
    expect(payroll.pillar).toBe('expense');
    expect(payroll.scope).toBe('business');
    expect(payroll.expenseCategory).toBe('payroll');
    expect(payroll.beneficiaryName).toBe('María');
    expect(payroll.title).toBe('Nómina — María');
    expect(payroll.sinTicket).toBe(true);
    expect(payroll.vaultHint).toBe('cash');
  });
});
