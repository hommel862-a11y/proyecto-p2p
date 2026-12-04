import {
  ApplicationConfig,
  ErrorHandler,
  isDevMode,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';
import { provideRouter, withHashLocation } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { Capacitor } from '@capacitor/core';
import { routes } from './app.routes';
import { GlobalErrorHandler } from './core/error-handler';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    // HashLocationStrategy: la app carga también sobre file:// (útil para empaquetado Electron y APK sin server)
    provideRouter(routes, withHashLocation()),
    // En Electron y en Capacitor Android/iOS, el Service Worker local causa caché obsoleta
    // al actualizar el APK o fallos al navegar entre módulos lazy-loaded. Solo se habilita en PWA web.
    provideServiceWorker('ngsw-worker.js', {
      enabled:
        !isDevMode() &&
        typeof window !== 'undefined' &&
        !Capacitor.isNativePlatform() &&
        !(window as unknown as { electron?: unknown }).electron &&
        !navigator?.userAgent?.toLowerCase().includes('electron'),
      registrationStrategy: 'registerWhenStable:30000',
    }),
    { provide: ErrorHandler, useClass: GlobalErrorHandler },
  ],
};
