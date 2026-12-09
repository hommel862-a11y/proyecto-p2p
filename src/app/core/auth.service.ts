import { Injectable, computed, inject, signal } from '@angular/core';
import { NativeHttpService } from './native-http.service';
import { StorageService } from './storage';
import { ToastService } from './toast.service';

export type AuthProviderKind = 'local' | 'google';

export interface UserAccountProfile {
  readonly id: string;
  readonly provider: AuthProviderKind;
  readonly displayName: string;
  readonly email: string | null;
  readonly avatarInitials: string;
  readonly syncEnabled: boolean;
  readonly lastSyncedAt: string | null;
  readonly createdAt: string;
}

export interface CloudAuthConfig {
  readonly supabaseUrl: string;
  readonly supabaseAnonKey: string;
  readonly googleWebClientId: string;
}

export interface SupabaseConnectionResult {
  readonly ok: boolean;
  readonly googleEnabled: boolean;
  readonly message: string;
}

interface SupabaseAuthSettingsResponse {
  readonly disable_signup?: boolean;
  readonly external?: Record<string, boolean | undefined>;
}

const AUTH_PROFILE_KEY = 'p2p.auth.profile.v1';
const AUTH_CLOUD_CFG_KEY = 'p2p.auth.cloud_config.v1';

function isForbiddenServiceRoleKey(rawKey: string): boolean {
  const key = rawKey.trim();
  if (!key) return false;
  if (key.toLowerCase().startsWith('sb_secret_')) return true;

  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const decoded =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(decoded) as { role?: unknown };
    return typeof payload?.role === 'string' && payload.role.toLowerCase() === 'service_role';
  } catch {
    return false;
  }
}

/**
 * Offline-First User Account & Google Sign-In Service.
 *
 * Keeps P2P trading 100% functional offline in local mode while providing the
 * account profile, Google Sign-In readiness (Supabase Auth + Android Credential Manager),
 * and Desktop <-> Mobile sync state. Exchange API secrets remain strictly local in
 * SecureVaultService and are never uploaded in plaintext.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly storage = inject(StorageService);
  private readonly toast = inject(ToastService);
  private readonly http = inject(NativeHttpService, { optional: true });

  readonly profile = signal<UserAccountProfile>(this.loadProfile());
  readonly cloudConfig = signal<CloudAuthConfig>(this.loadCloudConfig());
  readonly isSigningIn = signal<boolean>(false);
  readonly isTestingConnection = signal<boolean>(false);
  readonly lastConnectionStatus = signal<SupabaseConnectionResult | null>(null);

  readonly isGoogleConnected = computed<boolean>(() => this.profile().provider === 'google');
  readonly hasCloudCredentials = computed<boolean>(() => {
    const cfg = this.cloudConfig();
    return Boolean(cfg.supabaseUrl.trim() && cfg.supabaseAnonKey.trim() && cfg.googleWebClientId.trim());
  });

  readonly syncStatusLabel = computed<string>(() => {
    const p = this.profile();
    if (p.provider === 'google' && p.syncEnabled) {
      return p.lastSyncedAt ? 'Sincronizado (Google)' : 'Cuenta Google Activa';
    }
    return 'Modo Local (Offline)';
  });

  saveCloudConfig(config: CloudAuthConfig): boolean {
    const rawUrl = config.supabaseUrl.trim();
    const anonKey = config.supabaseAnonKey.trim();
    const clientId = config.googleWebClientId.trim();

    if (!rawUrl && !anonKey && !clientId) {
      this.clearCloudConfig();
      return true;
    }

    if (!rawUrl || !anonKey) {
      this.toast.error('Ingresa Supabase URL y Publishable/Anon Key para guardar.', 'Supabase Auth');
      return false;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      this.toast.error('URL de Supabase inválida. Usa el formato https://<ref>.supabase.co', 'Supabase Auth');
      return false;
    }
    if (parsed.protocol !== 'https:') {
      this.toast.error('Supabase URL debe usar HTTPS.', 'Supabase Auth');
      return false;
    }
    if (isForbiddenServiceRoleKey(anonKey)) {
      this.toast.error(
        'Bloqueado por seguridad: nunca guardes una clave service_role o sb_secret_ en el cliente móvil/web. Usa solo Publishable / Anon Key.',
        'Supabase Auth',
      );
      return false;
    }

    const cleaned: CloudAuthConfig = {
      supabaseUrl: parsed.origin,
      supabaseAnonKey: anonKey,
      googleWebClientId: clientId,
    };
    this.cloudConfig.set(cleaned);
    this.lastConnectionStatus.set(null);
    this.storage.set(AUTH_CLOUD_CFG_KEY, cleaned);
    this.toast.success('Configuración de cuenta Google / Supabase guardada.', 'Cuenta');
    return true;
  }

  clearCloudConfig(): void {
    const empty: CloudAuthConfig = {
      supabaseUrl: '',
      supabaseAnonKey: '',
      googleWebClientId: '',
    };
    this.cloudConfig.set(empty);
    this.lastConnectionStatus.set(null);
    this.storage.set(AUTH_CLOUD_CFG_KEY, empty);
    if (this.isGoogleConnected()) {
      this.signOutToLocal();
    } else {
      this.toast.info('Credenciales cloud limpiadas. Operando en Modo Local.', 'Cuenta');
    }
  }

  /**
   * Probes public GoTrue `/auth/v1/settings` using the publishable/anon key only
   * (never `service_role`) to confirm reachability and whether Google OAuth is enabled.
   */
  async testSupabaseConnection(override?: Partial<CloudAuthConfig>): Promise<SupabaseConnectionResult> {
    if (this.isTestingConnection()) {
      return (
        this.lastConnectionStatus() ?? {
          ok: false,
          googleEnabled: false,
          message: 'Prueba en curso...',
        }
      );
    }

    const current = this.cloudConfig();
    const urlStr = (override?.supabaseUrl ?? current.supabaseUrl).trim();
    const anonKey = (override?.supabaseAnonKey ?? current.supabaseAnonKey).trim();

    if (!urlStr || !anonKey) {
      const res: SupabaseConnectionResult = {
        ok: false,
        googleEnabled: false,
        message: 'Ingresa Supabase URL y Publishable/Anon Key antes de probar.',
      };
      this.lastConnectionStatus.set(res);
      this.toast.warn(res.message, 'Supabase Auth');
      return res;
    }

    if (isForbiddenServiceRoleKey(anonKey)) {
      const res: SupabaseConnectionResult = {
        ok: false,
        googleEnabled: false,
        message: 'Clave rechazada: usa solo Publishable / Anon Key, nunca service_role.',
      };
      this.lastConnectionStatus.set(res);
      this.toast.error(res.message, 'Supabase Auth');
      return res;
    }

    let origin: string;
    try {
      const parsed = new URL(urlStr);
      if (parsed.protocol !== 'https:') {
        const res: SupabaseConnectionResult = {
          ok: false,
          googleEnabled: false,
          message: 'Supabase URL debe comenzar con https://',
        };
        this.lastConnectionStatus.set(res);
        this.toast.error(res.message, 'Supabase Auth');
        return res;
      }
      origin = parsed.origin;
    } catch {
      const res: SupabaseConnectionResult = {
        ok: false,
        googleEnabled: false,
        message: 'Formato de Supabase URL inválido.',
      };
      this.lastConnectionStatus.set(res);
      this.toast.error(res.message, 'Supabase Auth');
      return res;
    }

    this.isTestingConnection.set(true);
    try {
      const endpoint = `${origin}/auth/v1/settings`;
      const headers = {
        apikey: anonKey,
        Accept: 'application/json',
      };

      const data = this.http
        ? await this.http.get<SupabaseAuthSettingsResponse>(endpoint, {
            headers,
            timeoutMs: 8000,
          })
        : await (async () => {
            const resp = await fetch(endpoint, { headers, signal: AbortSignal.timeout(8000) });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            return (await resp.json()) as SupabaseAuthSettingsResponse;
          })();

      const isValidGoTrueShape =
        Boolean(data) &&
        typeof data === 'object' &&
        'external' in data &&
        data.external !== null &&
        typeof data.external === 'object';

      if (!isValidGoTrueShape) {
        const result: SupabaseConnectionResult = {
          ok: false,
          googleEnabled: false,
          message: 'El endpoint no devolvió una respuesta válida de Supabase Auth (/auth/v1/settings).',
        };
        this.lastConnectionStatus.set(result);
        this.toast.error(result.message, 'Supabase Auth');
        return result;
      }

      const googleEnabled = data.external?.['google'] === true;
      const message = googleEnabled
        ? 'Supabase Auth conectado · Proveedor Google ACTIVO.'
        : 'Supabase Auth conectado · Falta activar Google en Authentication -> Providers.';
      const result: SupabaseConnectionResult = { ok: true, googleEnabled, message };
      this.lastConnectionStatus.set(result);
      if (googleEnabled) {
        this.toast.success(message, 'Supabase Auth');
      } else {
        this.toast.warn(message, 'Supabase Auth');
      }
      return result;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const result: SupabaseConnectionResult = {
        ok: false,
        googleEnabled: false,
        message: `No se pudo contactar Supabase Auth: ${msg}`,
      };
      this.lastConnectionStatus.set(result);
      this.toast.error(result.message, 'Supabase Auth');
      return result;
    } finally {
      this.isTestingConnection.set(false);
    }
  }

  /**
   * Verifies cloud readiness honestly without fabricating an authenticated session.
   * Full OAuth sign-in requires a verified token exchange on device.
   */
  async signInWithGoogle(): Promise<boolean> {
    if (this.isSigningIn()) return false;
    this.isSigningIn.set(true);

    try {
      if (!this.hasCloudCredentials()) {
        this.toast.warn(
          'Configura Supabase URL, Publishable/Anon Key y Google Web Client ID para activar el inicio con Google.',
          'Cuenta Google',
        );
        return false;
      }

      const probe = await this.testSupabaseConnection();
      if (!probe.ok || !probe.googleEnabled) {
        return false;
      }

      this.toast.info(
        'Supabase Auth y proveedor Google verificados. Falta integrar el flujo OAuth nativo en el dispositivo; operando en Modo Local seguro.',
        'Cuenta Google',
      );
      return false;
    } finally {
      this.isSigningIn.set(false);
    }
  }

  updateLocalProfile(displayName: string): void {
    const cleaned = displayName.trim();
    if (!cleaned) return;
    const cur = this.profile();
    this.persistProfile({
      ...cur,
      displayName: cleaned,
      avatarInitials: this.computeInitials(cleaned),
    });
    this.toast.success('Perfil local actualizado.', 'Cuenta');
  }

  signOutToLocal(): void {
    const cur = this.profile();
    this.persistProfile({
      ...cur,
      provider: 'local',
      email: null,
      syncEnabled: false,
      lastSyncedAt: null,
    });
    this.toast.info('Sesión cerrada. Operando en modo local offline.', 'Cuenta');
  }

  private persistProfile(profile: UserAccountProfile): void {
    this.profile.set(profile);
    this.storage.set(AUTH_PROFILE_KEY, profile);
  }

  private loadProfile(): UserAccountProfile {
    const saved = this.storage.get<UserAccountProfile>(AUTH_PROFILE_KEY);
    if (saved && typeof saved.displayName === 'string' && saved.displayName.trim()) {
      return saved;
    }
    const created: UserAccountProfile = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `local-${Date.now()}`,
      provider: 'local',
      displayName: 'Operador P2P',
      email: null,
      avatarInitials: 'OP',
      syncEnabled: false,
      lastSyncedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.storage.set(AUTH_PROFILE_KEY, created);
    return created;
  }

  private loadCloudConfig(): CloudAuthConfig {
    const saved = this.storage.get<CloudAuthConfig>(AUTH_CLOUD_CFG_KEY);
    return {
      supabaseUrl: saved?.supabaseUrl ?? '',
      supabaseAnonKey: saved?.supabaseAnonKey ?? '',
      googleWebClientId: saved?.googleWebClientId ?? '',
    };
  }

  private computeInitials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'OP';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
}
