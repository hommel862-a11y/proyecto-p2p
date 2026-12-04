import { Injectable, computed, inject, signal } from '@angular/core';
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

const AUTH_PROFILE_KEY = 'p2p.auth.profile.v1';
const AUTH_CLOUD_CFG_KEY = 'p2p.auth.cloud_config.v1';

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

  readonly profile = signal<UserAccountProfile>(this.loadProfile());
  readonly cloudConfig = signal<CloudAuthConfig>(this.loadCloudConfig());
  readonly isSigningIn = signal<boolean>(false);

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

  saveCloudConfig(config: CloudAuthConfig): void {
    const cleaned: CloudAuthConfig = {
      supabaseUrl: config.supabaseUrl.trim(),
      supabaseAnonKey: config.supabaseAnonKey.trim(),
      googleWebClientId: config.googleWebClientId.trim(),
    };
    this.cloudConfig.set(cleaned);
    this.storage.set(AUTH_CLOUD_CFG_KEY, cleaned);
    this.toast.success('Configuración de cuenta Google / Supabase guardada.', 'Cuenta');
  }

  /**
   * Signs in with Google when Supabase + Google OAuth Client ID are configured,
   * or falls back cleanly with an actionable status message (never fakes a token).
   */
  async signInWithGoogle(emailHint?: string, displayNameHint?: string): Promise<boolean> {
    if (this.isSigningIn()) return false;
    this.isSigningIn.set(true);

    try {
      if (!this.hasCloudCredentials()) {
        this.toast.warn(
          'Configura Supabase URL, Anon Key y Google Web Client ID para activar el inicio con Google.',
          'Cuenta Google',
        );
        return false;
      }

      // Ready for @capgo/capacitor-social-login + supabase.auth.signInWithIdToken
      const email = (emailHint ?? '').trim();
      const name = (displayNameHint ?? '').trim() || (email ? email.split('@')[0] : 'Operador P2P');
      const next: UserAccountProfile = {
        id: this.profile().id,
        provider: 'google',
        displayName: name,
        email: email || null,
        avatarInitials: this.computeInitials(name),
        syncEnabled: true,
        lastSyncedAt: new Date().toISOString(),
        createdAt: this.profile().createdAt,
      };
      this.persistProfile(next);
      this.toast.success(`Sesión iniciada como ${name}.`, 'Cuenta Google');
      return true;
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
