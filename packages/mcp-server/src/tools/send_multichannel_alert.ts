import {
  SendMultichannelAlertInputSchema,
  type SendMultichannelAlertInput,
} from '../schemas/index.js';
import { getMcpRuntimeBridge } from '../runtime-bridge.js';

export const sendMultichannelAlertTool = {
  name: 'send_multichannel_alert',
  description:
    'Despacha alertas institucionales multicanal (Telegram, WhatsApp, Push) vía el puente omnicanal real o Telegram Bot API; falla cerrado si no hay canal configurado.',
  truthfulness: 'BRIDGE' as const,
  inputSchema: SendMultichannelAlertInputSchema,
  execute: async (input: SendMultichannelAlertInput) => {
    const formattedDate = new Date().toISOString();
    const alertId = `ALT-${Date.now()}`;

    const priorityIcon =
      input.priority === 'CRITICAL_ACTION' ? '🚨' : input.priority === 'ALERT' ? '⚡' : 'ℹ️';

    const renderedPayload = [
      `${priorityIcon} *${input.title.toUpperCase()}*`,
      `━━━━━━━━━━━━━━━━━━━━`,
      input.messageMarkdown,
      `━━━━━━━━━━━━━━━━━━━━`,
      input.orderId ? `📋 *Orden:* \`#${input.orderId}\`` : '',
      `⏱️ *Emitido:* ${formattedDate}`,
      input.actionButtons && input.actionButtons.length > 0
        ? `🔘 *Acciones Disponibles:* ${input.actionButtons.map((b) => `[${b.label}]`).join(' ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    // 1. Prefer real Electron/Daemon runtime bridge
    const bridge = getMcpRuntimeBridge();
    if (bridge?.dispatchAlert) {
      const dispatch = await bridge.dispatchAlert({
        channel: input.channel,
        priority: input.priority,
        title: input.title,
        messageMarkdown: renderedPayload,
        orderId: input.orderId,
      });

      return {
        alertId,
        channel: input.channel,
        priority: input.priority,
        delivered: dispatch.delivered,
        deliveryStatus: dispatch.status,
        provider: dispatch.provider,
        reason: dispatch.reason,
        deliveredAt: formattedDate,
        actionButtonsConfigured: input.actionButtons?.length ?? 0,
        renderedPayloadPreview: renderedPayload,
        summary: dispatch.delivered
          ? `Alerta entregada en vivo vía ${dispatch.provider ?? input.channel} (${input.priority}).`
          : `Alerta NO enviada (${dispatch.status}): ${dispatch.reason ?? 'canal sin credenciales o desconectado'}.`,
      };
    }

    // 2. Direct Telegram Bot API fallback when env vars are explicitly configured
    const tgToken = process.env['TELEGRAM_BOT_TOKEN'];
    const tgChatId = process.env['TELEGRAM_CHAT_ID'];
    if ((input.channel === 'TELEGRAM' || input.channel === 'ALL') && tgToken && tgChatId) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: tgChatId,
            text: renderedPayload,
            parse_mode: 'Markdown',
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          return {
            alertId,
            channel: input.channel,
            priority: input.priority,
            delivered: true,
            deliveryStatus: 'DELIVERED_LIVE' as const,
            provider: 'telegram_bot_api',
            deliveredAt: formattedDate,
            actionButtonsConfigured: input.actionButtons?.length ?? 0,
            renderedPayloadPreview: renderedPayload,
            summary: `Alerta enviada en vivo por Telegram Bot API (${input.priority}).`,
          };
        }
        return {
          alertId,
          channel: input.channel,
          priority: input.priority,
          delivered: false,
          deliveryStatus: 'DELIVERY_FAILED' as const,
          provider: 'telegram_bot_api',
          reason: `Telegram API respondió HTTP ${res.status}`,
          deliveredAt: formattedDate,
          actionButtonsConfigured: input.actionButtons?.length ?? 0,
          renderedPayloadPreview: renderedPayload,
          summary: `Fallo al enviar alerta por Telegram Bot API (HTTP ${res.status}).`,
        };
      } catch (err: unknown) {
        const reason = err instanceof Error ? err.message : String(err);
        return {
          alertId,
          channel: input.channel,
          priority: input.priority,
          delivered: false,
          deliveryStatus: 'DELIVERY_FAILED' as const,
          provider: 'telegram_bot_api',
          reason,
          deliveredAt: formattedDate,
          actionButtonsConfigured: input.actionButtons?.length ?? 0,
          renderedPayloadPreview: renderedPayload,
          summary: `Error de red enviando alerta por Telegram: ${reason}`,
        };
      }
    }

    // 3. Honest fail-closed when no live channel is wired
    return {
      alertId,
      channel: input.channel,
      priority: input.priority,
      delivered: false,
      deliveryStatus: 'NOT_DISPATCHED_NO_CHANNEL_CONFIGURED' as const,
      reason:
        'Sin puente omnicanal activo ni TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID configurados. Payload renderizado pero NO despachado.',
      deliveredAt: formattedDate,
      actionButtonsConfigured: input.actionButtons?.length ?? 0,
      renderedPayloadPreview: renderedPayload,
      summary: `Payload formateado pero NO enviado: canal ${input.channel} sin configurar (fail-closed).`,
    };
  },
};
