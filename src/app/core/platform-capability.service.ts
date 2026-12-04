import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';

/**
 * Routes strictly bound to Electron Desktop runtime (SQLite WAL, stdio/SSE MCP,
 * Windows filesystem paths, local FFmpeg, or desktop-only dense modeling).
 * Hidden from Android/Mobile navigation so field operators never hit dead screens.
 */
export const DESKTOP_ONLY_ROUTES: readonly string[] = [
  '/agencia-360',
  '/mcp',
  '/agents',
  '/copilot',
  '/growth-projector',
  '/guide',
];

@Injectable({ providedIn: 'root' })
export class PlatformCapabilityService {
  private readonly destroyRef = inject(DestroyRef, { optional: true });

  readonly isMobileNative = signal<boolean>(this.detectNativeMobile());
  readonly isElectron = signal<boolean>(this.detectElectron());
  readonly isMobileViewport = signal<boolean>(this.detectMobileViewport());

  /** True when running inside Capacitor Android/iOS OR on a narrow mobile viewport (<= 768px). */
  readonly isMobileMode = computed<boolean>(
    () => this.isMobileNative() || this.isMobileViewport(),
  );

  constructor() {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const mql = window.matchMedia('(max-width: 768px)');
      const onChange = (e: MediaQueryListEvent): void => {
        this.isMobileViewport.set(e.matches);
      };
      mql.addEventListener('change', onChange);
      this.destroyRef?.onDestroy(() => mql.removeEventListener('change', onChange));
    }
  }

  isRouteAllowedOnMobile(routePath: string): boolean {
    const normalized = routePath.startsWith('/') ? routePath : `/${routePath}`;
    return !DESKTOP_ONLY_ROUTES.includes(normalized);
  }

  private detectNativeMobile(): boolean {
    try {
      return typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
    } catch {
      return false;
    }
  }

  private detectElectron(): boolean {
    if (typeof window === 'undefined') return false;
    const win = window as unknown as { electron?: unknown };
    return Boolean(win.electron) || navigator?.userAgent?.toLowerCase().includes('electron');
  }

  private detectMobileViewport(): boolean {
    if (typeof window === 'undefined') return false;
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(max-width: 768px)').matches;
    }
    return window.innerWidth <= 768;
  }
}
