# P2P Decisor — Plataforma Institucional de Arbitraje P2P, Mesa Cambiaria y Finanzas 360

[![CI](https://github.com/hommel862-a11y/proyecto-p2p/actions/workflows/ci.yml/badge.svg)](https://github.com/hommel862-a11y/proyecto-p2p/actions/workflows/ci.yml)

![P2P Decisor — Cockpit Principal](docs/images/hero-banner.jpg)

**P2P Decisor (v1.5.1)** es una plataforma de apoyo a la decisión, ejecución asistida y control financiero diseñada para operaciones de **arbitraje P2P (USDT/VES/EUR)**, **mesa cambiaria multibanco BCV** y **tesorería Pyme** en el contexto venezolano.

Combina una interfaz **Spatial Liquid Glass** (4 temas) multiplataforma (**Angular 22 Web**, **Electron 44 Desktop** y **Capacitor 8 Android**) con motores deterministas (`@p2p/core`), un **Copiloto Estratega con IA** (Gemini ReAct + escudo HITL), un **Enjambre de Agentes Autónomos (`Agent Studio`)**, **71 herramientas MCP** (Bus MCP Federado `stdio`/`SSE`, Bóveda DPAPI, Binance Merchant SAPI, OFAC SDN SQLite, EVM Multi-Chain + TronGrid, Conciliador Bancario IMAP Read-Only, BCV Fail-Over, Evidence Vault SHA-256 y Supabase CRM) y conectividad omnicanal (**Binance P2P & SAPI**, **CotizaVe / BCV**, **Telegram Sentinel 2.0** y **WhatsApp Inbound Gateway**).

---

## Ecosistema de Módulos (19 Vistas)

![Módulos de P2P Decisor](docs/images/modules-showcase.jpg)

### Trading y Ejecución P2P

| Módulo | Ruta | Función principal |
| ------ | ---- | ----------------- |
| **Dashboard** | `/dashboard` | Cockpit principal: estado del kill-switch, exposición neta, veredicto de riesgo y accesos rápidos |
| **Spread Monitor (Inteligencia L2)** | `/spread` | Order book lado a lado (DOM Bid/Ask), *Active Offer Inspector*, spread real/neto, detección de depeg USDT y bento 65/35 |
| **Quantum Radar v4** | `/radar` | Escáner en tiempo real de oportunidades P2P, muros de liquidez (*merchant walls*), *taker locks* y anomalías |
| **Operador Binance (Desktop)** | *WebContentsView* | Dock aislado dentro de Electron con HUD en vivo y *deep-links* directos a anuncios sin exponer credenciales |
| **Merchant SAPI Publisher** | *Electron Main* | Publicación y repricing firmado contra Binance Merchant SAPI con soporte de proxy IP estática |

### Mesa Cambiaria y Finanzas 360

| Módulo | Ruta | Función principal |
| ------ | ---- | ----------------- |
| **Mesa Cambiaria BCV** | `/mesa-bcv` | Centinela multibanco, reloj VET, modalidades IGTF, split por cuenta, brecha BCV vs paralelo y ledger SQLite SHA-256 |
| **Triangulación Multidivisa** | `/triangulation` | Tasas CotizaVe por mercado, cálculo de brecha/spread multidivisa y auto-refresh configurable |
| **Cotizador de Remesas** | `/remittances` | Cálculo de costo real y comparación de rutas de envío internacional |
| **Calculadora de Ingresos** | `/income` | Conversión de meta de ingreso diario en USD a capital operativo requerido y tabla de disciplina por APR |
| **Proyector de Crecimiento** | `/growth-projector` | Proyección de capital por horizonte y comparación de rutas de reinversión |
| **Finanzas 360 (Pyme)** | `/finanzas-360` | Tesorería integral, análisis de capacidad Cashea, márgenes de aliados, gavetas/stock Pyme y runway |
| **Agencia Digital 360** | `/agencia-360` | Módulo de ejecución operativa para servicios y flujos de agencia |

### Inteligencia Artificial, Agentes y MCP

| Módulo | Ruta | Función principal |
| ------ | ---- | ----------------- |
| **Copiloto Estratega IA** | `/copilot` | Chat con streaming en vivo, adjuntos multimodales (`Ctrl+V`), comando `/evaluar` por consenso y escudo HITL |
| **Agent Studio** | `/agents` | Plataforma de 3 vistas: Fleet Dashboard, Live Sandbox y Forensic Ledger (`agent_runs`) con `AgentDaemonScheduler` |
| **Centro MCP** | `/mcp` | Centro de Control Spatial Liquid Glass: protocolo MCP real, Federación `stdio`/`SSE`, Bóveda DPAPI, Zod Auto-Form, OFAC SDN local, Conciliador IMAP VE, Evidence Vault, Binance SAPI, EVM/TronGrid y auditoría SHA-256 (71 tools) |

### Riesgo, Cumplimiento, Contabilidad y Omnicanalidad

| Módulo | Ruta | Función principal |
| ------ | ---- | ----------------- |
| **Registro de Operaciones** | `/log` | Ledger CRUD con contabilidad FIFO, PnL, exposición, racha de errores, exportación CSV y respaldo JSON |
| **Reglas de Riesgo** | `/risk` | Barreras de seguridad configurables (spread mínimo, límites de pérdida, topes operativos) + kill-switch |
| **Comprobantes & OCR** | `/receipts` | OCR forense (`Tesseract.js`) adaptado a recibos bancarios VE + escudo anti-fraude |
| **Compliance & Quant Cockpit** | `/compliance-cockpit` | Verificación KYC de 5 gates, listas negras, análisis de taint y métricas cuantitativas |
| **Analítica & Cumplimiento** | `/stats` | Agregación por día/mes/trimestre (UTC), filtrado por par, volumen y comisiones |
| **Guía de Uso** | `/guide` | Documentación integrada de cada módulo y buenas prácticas operativas |

---

## Arquitectura Multi-Workspace e IA

![Arquitectura P2P Decisor](docs/images/architecture.jpg)

### Capas del Sistema

1. **Clientes (`src/app`, `electron/`, `android/`)**:
   - **Angular 22** (Zoneless, Signals, Standalone Components, Lazy Loading, Spatial Liquid Glass).
   - **Electron 44** (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, IPC estrecho + `WebContentsView` aislado para Binance).
   - **Capacitor 8** (Android con notificaciones locales y experiencia móvil adaptativa).
2. **Core Determinista y Bóveda (`projects/core`, `electron/main/db`)**:
   - **`@p2p/core`**: librería pura y determinista sin dependencias de framework ni red (`spread.ts`, `income.ts`, `rules.ts`, `log.ts`, `stats.ts`, `repricer.ts`, `compliance.ts`, `breakeven.ts`, `delta-neutral-hedge.ts`, entre otros). Verificada byte a byte contra `electron/main/vendor` mediante `npm run check:vendor`.
   - **SQLite + DPAPI (`safeStorage`)**: persistencia local con ledger forense (`agent_runs`, ledger FX SHA-256) y cifrado nativo del sistema operativo en modo *fail-closed* (nunca degrada a texto plano).
3. **IA, Agentes y MCP (`electron/main/agents`, `packages/mcp-server`)**:
   - **Copiloto Gemini ReAct**: preserva `thoughtSignature` en llamadas a herramientas, reintenta errores transitorios y aplica control *Human-In-The-Loop* (HITL) en acciones críticas.
   - **Agent Studio**: registro modular de agentes especialistas (Investigador Web/Regulatorio, Director Financiero & Tesorero, Estratega Cuantitativo, Oficial de Cumplimiento & Riesgo, Sentinel, Dispute Auditor, Exchange Intel) con scheduler autónomo.
   - **MCP Server (`packages/mcp-server`)**: expone **60 herramientas** vía `stdio` y `SSE`, con validación Zod, *rate limiting* y *audit trail* SHA-256. Puede ejecutarse completo o por servidor temático (`--server=p2p-macro-predictor`, `p2p-portfolio-risk`, `p2p-arbitrage-engine`).
4. **Omnicanalidad (`packages/telegram-daemon`, `packages/inbound-gateway`)**:
   - **Telegram Sentinel 2.0**: worker 24/7 con alertas de spread, comando `/mesa`, pairing privado con OTP de 6 dígitos y verificación `FX_BOUGHT` firmada con nonces HMAC-SHA256.
   - **WhatsApp Inbound Gateway**: recepción de comprobantes, sincronización de hilos en CRM, resolución `@lid` y normalización de números venezolanos (`04xx`).

---

## Seguridad (Fail-Closed por Diseño)

- **Aislamiento Electron**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` y API de `preload` validada por tests contra lista blanca.
- **Bóveda de Secretos (`SecureVaultService`)**: credenciales de Telegram, CotizaVe, Gemini y Binance cifradas con `safeStorage` en Electron (DPAPI) o WebCrypto (AES-GCM) en web. Si el sistema operativo no puede cifrar, falla cerrado.
- **Integridad de Ledger y Mensajería**: deduplicación de eventos bancarios, ledger FX con hash SHA-256 y autenticación HMAC-SHA256 / OTP en comandos remotos de Telegram.
- **Resiliencia de Red**: *Circuit breakers* en proveedores externos (Binance P2P y CotizaVe) con degradación controlada a caché/error.

---

## Stack Tecnológico

- **Frontend**: Angular 22, TypeScript ~6, RxJS 7.8, SCSS (Spatial Liquid Glass — 4 temas)
- **Desktop & Mobile**: Electron 44 (`electron-builder`), Capacitor 8 (Android)
- **IA & Protocolo**: Gemini API (ReAct + multimodal), `@modelcontextprotocol/sdk` 1.30, Zod 4
- **OCR & Utilidades**: Tesseract.js 7, `qrcode`
- **Testing & Calidad**: Vitest 4, Playwright 1.62 (Web + Electron), ESLint 10, Prettier

---

## Inicio Rápido

### Requisitos

- **Node.js** `>=20.18.0 <26.0.0` (recomendado Node 22+)
- **npm** `11+`
- **JDK 21 + Android SDK** (solo para compilación Android)

### Desarrollo y Validación

```bash
# Instalar dependencias
npm install

# Servidor de desarrollo web (http://localhost:4200)
npm start

# Aplicación de escritorio Electron en modo desarrollo
npm run electron:dev

# Validación integral (vendor sync + typecheck + MCP + Electron)
npm run validate:all
```

### Comandos por Módulo

```bash
# Tests unitarios
npx ng test p2p --no-watch     # App Angular
npx ng test core --no-watch    # @p2p/core
npm run test:electron          # Electron shell
npm run eval:copilot           # Suite de evaluación del Copiloto IA
npm run mcp:test               # MCP server
npm run inbound:test           # WhatsApp Inbound Gateway

# Servidores y Daemons
npm run mcp:build && npm run mcp:dev
npm run telegram:daemon:build && npm run telegram:daemon:start
npm run inbound:build && npm run inbound:start

# E2E (Playwright)
npm run e2e                    # Web
npm run e2e:electron           # Electron (requiere build previo)
```

### Build de Producción

```bash
# Bundle Web / PWA
npm run build:sw

# Desktop Windows (.exe)
npm run electron:build

# Android
npm run cap:sync
npm run cap:build
```

---

## Estructura del Proyecto

```text
├── src/app/                    # Aplicación Angular 22 (19 features, core services, Liquid Glass)
├── projects/core/              # @p2p/core — lógica pura framework-agnostic
├── packages/
│   ├── mcp-server/             # Servidor MCP (60 tools, stdio + SSE)
│   ├── telegram-daemon/        # Telegram Sentinel 2.0 (OTP, HMAC-SHA256, /mesa)
│   └── inbound-gateway/        # Gateway de mensajería WhatsApp & CRM
├── electron/                   # Shell Electron 44 (IPC, SQLite, safeStorage, SAPI, WebContentsView)
│   └── main/agents/            # Agent Studio, DaemonScheduler y enjambre autónomo
├── agencia-digital-360/        # Recursos y flujos de Agencia Digital 360
├── docs/
│   ├── images/                 # Imágenes descriptivas del README
│   └── backtesting/            # Datasets y reportes de backtesting
├── e2e/                        # Suites Playwright (Web + Electron)
├── scripts/                    # Utilidades (sync-vendor-core, backtest, typecheck, simuladores)
└── .github/workflows/ci.yml    # Pipeline CI/CD y releases automáticos
```

---

## CI/CD

GitHub Actions (`.github/workflows/ci.yml`) automatiza las pruebas unitarias, compilación web, E2E con Playwright, empaquetado de Electron (`electron:build`), generación del APK Android y publicación de **GitHub Releases** con los instaladores de Windows.

---

## Licencia y Aviso de Riesgo

Uso personal e interno. Desarrollado como **herramienta de apoyo a la decisión**, no constituye asesoría financiera. Las operaciones de arbitraje P2P y cambio de divisas conllevan riesgo de pérdida.
