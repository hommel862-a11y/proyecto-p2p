import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PlatformCapabilityService, DESKTOP_ONLY_ROUTES } from './platform-capability.service';
import { VoiceDictationService } from './voice-dictation.service';
import { AuthService } from './auth.service';
import { NativeHttpService } from './native-http.service';
import { P2P_STORAGE } from './storage';
import { MemoryStorage } from './memory-storage';
import { IndexedDbStorageService } from './indexed-db-storage.service';

describe('PlatformCapabilityService & Universal Voice Dictation', () => {
  let platform: PlatformCapabilityService;
  let voice: VoiceDictationService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    platform = TestBed.inject(PlatformCapabilityService);
    voice = TestBed.inject(VoiceDictationService);
  });

  it('blocks the 5 desktop-only routes on mobile while allowing /guide and core field ops routes', () => {
    expect(DESKTOP_ONLY_ROUTES.length).toBe(5);
    for (const deadRoute of DESKTOP_ONLY_ROUTES) {
      expect(platform.isRouteAllowedOnMobile(deadRoute)).toBe(false);
    }
    expect(platform.isRouteAllowedOnMobile('/dashboard')).toBe(true);
    expect(platform.isRouteAllowedOnMobile('/spread')).toBe(true);
    expect(platform.isRouteAllowedOnMobile('/log')).toBe(true);
    expect(platform.isRouteAllowedOnMobile('/remittances')).toBe(true);
    expect(platform.isRouteAllowedOnMobile('/finanzas-360')).toBe(true);
    expect(platform.isRouteAllowedOnMobile('/guide')).toBe(true);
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

describe('AuthService Supabase Readiness & Connection Probe', () => {
  const backingStorage = new MemoryStorage();

  beforeEach(() => {
    backingStorage.clear();
  });

  it('rejects insecure URLs and service_role keys, normalizes to origin, and persists across re-instantiation', async () => {
    const mockGet = vi.fn().mockResolvedValue({
      disable_signup: false,
      external: { google: true },
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: P2P_STORAGE, useValue: backingStorage },
        { provide: IndexedDbStorageService, useValue: null },
        { provide: NativeHttpService, useValue: { get: mockGet } },
      ],
    });

    const auth = TestBed.inject(AuthService);

    expect(
      auth.saveCloudConfig({
        supabaseUrl: 'http://insecure.supabase.co',
        supabaseAnonKey: 'sb_publishable_demo',
        googleWebClientId: '123.apps.googleusercontent.com',
      }),
    ).toBe(false);

    // Rejects sb_secret_...
    expect(
      auth.saveCloudConfig({
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'sb_secret_forbidden_key',
        googleWebClientId: '123.apps.googleusercontent.com',
      }),
    ).toBe(false);

    // Rejects JWT carrying role: service_role
    const serviceJwt = `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ role: 'service_role' }))}.sig`;
    expect(
      auth.saveCloudConfig({
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: serviceJwt,
        googleWebClientId: '123.apps.googleusercontent.com',
      }),
    ).toBe(false);

    // Normalizes path/query to strict origin and persists to backingStorage
    expect(
      auth.saveCloudConfig({
        supabaseUrl: 'https://demo.supabase.co/auth/v1?x=1',
        supabaseAnonKey: 'sb_publishable_demo',
        googleWebClientId: '123.apps.googleusercontent.com',
      }),
    ).toBe(true);

    const rawSaved = backingStorage.getItem('p2p.auth.cloud_config.v1');
    expect(rawSaved).toContain('"supabaseUrl":"https://demo.supabase.co"');

    // Re-instantiate AuthService to verify loadCloudConfig() reads persisted data
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: P2P_STORAGE, useValue: backingStorage },
        { provide: IndexedDbStorageService, useValue: null },
        { provide: NativeHttpService, useValue: { get: mockGet } },
      ],
    });
    const rehydrated = TestBed.inject(AuthService);
    expect(rehydrated.hasCloudCredentials()).toBe(true);
    expect(rehydrated.cloudConfig().supabaseUrl).toBe('https://demo.supabase.co');

    const res = await rehydrated.testSupabaseConnection();
    expect(mockGet).toHaveBeenCalledWith('https://demo.supabase.co/auth/v1/settings', {
      headers: {
        apikey: 'sb_publishable_demo',
        Accept: 'application/json',
      },
      timeoutMs: 8000,
    });
    expect(res.ok).toBe(true);
    expect(res.googleEnabled).toBe(true);

    // Never fakes connected Google session state without a real OAuth exchange
    const signedIn = await rehydrated.signInWithGoogle();
    expect(signedIn).toBe(false);
    expect(rehydrated.isGoogleConnected()).toBe(false);
  });

  it('rejects non-GoTrue 200 payloads, insecure overrides, and network failures in testSupabaseConnection', async () => {
    const mockGet = vi.fn().mockResolvedValueOnce({ html: 'not-gotrue' }).mockRejectedValueOnce(new Error('HTTP 502'));

    TestBed.configureTestingModule({
      providers: [
        { provide: P2P_STORAGE, useValue: backingStorage },
        { provide: IndexedDbStorageService, useValue: null },
        { provide: NativeHttpService, useValue: { get: mockGet } },
      ],
    });
    const auth = TestBed.inject(AuthService);

    const httpUrlRes = await auth.testSupabaseConnection({
      supabaseUrl: 'http://bad.supabase.co',
      supabaseAnonKey: 'sb_publishable_demo',
    });
    expect(httpUrlRes.ok).toBe(false);
    expect(mockGet).not.toHaveBeenCalled();

    const secretKeyRes = await auth.testSupabaseConnection({
      supabaseUrl: 'https://demo.supabase.co',
      supabaseAnonKey: 'sb_secret_forbidden',
    });
    expect(secretKeyRes.ok).toBe(false);
    expect(mockGet).not.toHaveBeenCalled();

    const invalidShapeRes = await auth.testSupabaseConnection({
      supabaseUrl: 'https://demo.supabase.co',
      supabaseAnonKey: 'sb_publishable_demo',
    });
    expect(invalidShapeRes.ok).toBe(false);

    const netErrRes = await auth.testSupabaseConnection({
      supabaseUrl: 'https://demo.supabase.co',
      supabaseAnonKey: 'sb_publishable_demo',
    });
    expect(netErrRes.ok).toBe(false);
    expect(netErrRes.message).toContain('HTTP 502');
  });
});
