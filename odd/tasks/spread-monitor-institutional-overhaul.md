# ODD Feature: Spread Monitor Institutional Overhaul (Terminal Desk Pro)
Branch: `feat/p2p-decision-tool-mvp` | Proposal: `PROPUESTA_MONITOR_SPREAD_INSTITUCIONAL.md`
Scope: `src/app/features/spread-monitor/` (Microstructure L2, DOM Side-by-Side, Active Offer Inspector, Quant Advisor split layout, Audit Table, 4-theme Spatial Liquid Glass polish)

## Specs
- S1: "quiero que me acomodes el monitor spread en donde sale la parte La parte de inteligencia donde salen los recuadros de la izquierda que dicen 'dom binance p2p limpio vs crudo' está demasiado chiquita y cuando voy a tocar alguna, más en el libro de compra, me brinca la pantalla... no se bien el vendedor ni quién es la persona que está comerciando ni nada."
- S2: "La herramienta quedó demasiado grande. Como estaba en el momento que te dije estaba bien, solo que los recuadros quedaban demasiado angostos para ver los nombres y brincaban, pero también tenía el tema de ir a tomar ese anuncio y ahorita no lo tiene. Me gustaría tenerlo como antes."
- S3: "diseñemos ese nuevo dashboard institucional... de manera profesional, como hicimos radar cuantitativo y como se hizo el otro de mesa cambiaria, un dashboard mejor organizado y más limpio... no vas a dañar lo que ya hemos hecho, pero si hay que hacer una recomendaciones hazlas a medida de que potencien esa parte de la herramienta."
- S4: "implementa todo el plan y deja todo correctamente implementado"

## Tasks
- [x] T1 (S1, S3) [inline] — Compact Floating Liquid Glass Command Dock & Asymmetric 2-Column Bento Shell (`65%` Primary Workspace | `35%` Sticky Tactical Cockpit) in `microstructure-shield` and `microstructure-kpi-strip` | verified: ESLint + 56/56 Vitest + ng build dev
- [x] T2 (S1, S2, S3) [inline] — Rebuild `MicrostructureOrderbookLadderComponent` with Side-by-Side (`Lado a Lado` Bid | Ask) default + `Escalera` toggle, merchant search box, compact legible rows (merchant name, `%`, orders, `min-max Bs`, `Fijar`, explicit `⚡ Tomar`, `👤`), click-to-inspect offer selection, and fixed-height zero-CLS `What-If` dock | verified: ESLint + 56/56 Vitest + ng build dev
- [x] T3 (S2, S3, S4) [inline] — Add sticky `Inspector de Anuncio Activo` panel (merchant reputation, payment methods, `min-max Bs`, Taker lock check, FIFO delta, prominent `⚡ Tomar Anuncio en Binance P2P` CTA) and add backward-compatible `sectionMode` (`FULL` | `CHART_ONLY` | `STRATEGIST_ONLY`) to `MicrostructureQuantAdvisorComponent` so Chart+Brackets sit cleanly under DOM while Strategist+Inspector live in the right sticky rail | verified: ESLint + 56/56 Vitest + ng build dev
- [x] T4 (S3, S4) [inline] — Polish 4-theme Spatial Liquid Glass styling (`dark`, `apple-dark`, `light`, `neon-pink`) across `microstructure-audit-table`, `spread-monitor`, add regression tests, verify full `spread-monitor` Vitest suite + ESLint + Angular build, and commit cleanly | verified: ESLint + 56/56 Vitest + ng build dev

## Log
- L1: User requested fixing the Bid hover layout jump and cramped DOM Binance P2P card, restoring prominent "Tomar anuncio" action, avoiding oversized stacked cards, and implementing the approved 4-phase Institutional Spatial Liquid Glass overhaul (`PROPUESTA_MONITOR_SPREAD_INSTITUCIONAL.md`) aligned with Radar Cuantitativo and Mesa Cambiaria BCV.
