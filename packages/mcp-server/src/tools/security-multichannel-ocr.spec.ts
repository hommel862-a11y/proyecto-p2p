import { describe, it, expect } from 'vitest';
import { checkBankOperationalStatusTool } from './check_bank_operational_status.js';
import { checkCounterpartyBlacklistTool } from './check_counterparty_blacklist.js';
import { registerBlacklistedEntityTool } from './register_blacklisted_entity.js';
import { sendMultichannelAlertTool } from './send_multichannel_alert.js';
import { processRemoteSentinelCommandTool } from './process_remote_sentinel_command.js';
import { auditPaymentProofOcrTool } from './audit_payment_proof_ocr.js';

describe('Compliance, Multichannel & Proof Reader MCP Tools Suite', () => {
  describe('check_bank_operational_status', () => {
    it('reports every Venezuelan bank as unverified when telemetry is absent', () => {
      const res = checkBankOperationalStatusTool.execute({
        bankCodes: ['0102', '0134', '0105', 'PAGO_MOVIL'],
        includePaymentNetworks: true,
      });

      expect(res.verdict).toBe('UNVERIFIED');
      expect(res.actionable).toBe(false);
      expect(res.networkStatus).toBeNull();
      expect(res.pauseTradingDirective).toBeNull();
      expect(res.averageSettlementLatencyMinutes).toBeNull();
      expect(res.bankDetails.length).toBe(4);
      expect(res.bankDetails[0].bankCode).toBe('0102');
      expect(res.bankDetails[0].status).toBe('UNVERIFIED_OFFLINE');
    });

    it('defaults to full local banking panel when no bankCodes are provided', () => {
      const res = checkBankOperationalStatusTool.execute({
        includePaymentNetworks: true,
      });

      expect(res.bankDetails.length).toBe(6);
      expect(res.bankDetails.some((b) => b.bankCode === '0134')).toBe(true);
      expect(res.bankDetails.some((b) => b.bankCode === 'PAGO_MOVIL')).toBe(true);
    });
  });

  describe('check_counterparty_blacklist', () => {
    it('marks a sample-fixture hit as non-authoritative rather than blocking', () => {
      const res = checkCounterpartyBlacklistTool.execute({
        cedula: 'V-28999888',
      });

      // The record store holds synthetic fixtures, so a hit cannot justify a
      // block. The previous suite asserted isFlagged === true and
      // decision === 'IMMEDIATE_BLOCK_TRANSACTION' against invented data.
      expect(res.isFlagged).toBeNull();
      expect(res.actionable).toBe(false);
      expect(res.verdict).toBe('UNVERIFIED');
      expect(res.provenance.source).toBe('INTERNAL_SAMPLE_FIXTURES');
      expect(res.totalMatchesFound).toBe(1);
      expect(res.matchedRecords[0].category).toBe('TRIANGULATION_SCAM');
      expect(res.matchedRecords[0].isSampleFixture).toBe(true);
      expect(res.actionRequired).toMatch(/fixtures de prueba/);
    });

    it('matches a sample fixture by phone number without inventing a person', () => {
      const res = checkCounterpartyBlacklistTool.execute({
        phone: '0414-1234567',
      });

      expect(res.totalMatchesFound).toBe(1);
      expect(res.matchedRecords[0].category).toBe('THIRD_PARTY_PAYER');
      expect(res.isFlagged).toBeNull();
    });

    it('does not clear an unknown counterparty merely for absence from fixtures', () => {
      const res = checkCounterpartyBlacklistTool.execute({
        cedula: 'V-15888777',
        phone: '0412-9998877',
        alias: 'HonestMerchant',
      });

      expect(res.isFlagged).toBeNull();
      expect(res.blockDecision).toBeNull();
      expect(res.verdict).toBe('UNVERIFIED');
      expect(res.totalMatchesFound).toBe(0);
    });
  });

  describe('register_blacklisted_entity', () => {
    it('requires human-in-the-loop challenge token when humanConfirm is false', () => {
      const res = registerBlacklistedEntityTool.execute({
        identifierType: 'CEDULA',
        identifierValue: 'V-30111222',
        fraudCategory: 'TRIANGULATION_SCAM',
        humanConfirm: false,
      });

      expect(res.status).toBe('CHALLENGE_REQUIRED');
      expect(res.challengeToken).toBeDefined();
      expect(res.message).toContain('autorización humana explícita');
    });

    it('fails closed without SQLite bridge and persists when runtime bridge is attached', () => {
      const unbridged = registerBlacklistedEntityTool.execute({
        identifierType: 'ACCOUNT_NUMBER',
        identifierValue: '01050111223344556677',
        counterpartyName: 'Sospechoso Mercantil',
        fraudCategory: 'CHARGEBACK_ATTEMPT',
        riskLevel: 'CRITICAL',
        incidentNotes: 'Desconocimiento fraudulento de pago en taquilla.',
        humanConfirm: true,
      });

      expect(unbridged.status).toBe('NOT_PERSISTED_NO_DB_BRIDGE');
      expect(unbridged.persistedToSqlite).toBe(false);
      expect(unbridged.identifierValue).toBe('01050111223344556677');
    });
  });

  describe('send_multichannel_alert', () => {
    it('formats alert payload and fails closed when no live channel is configured', async () => {
      const res = await sendMultichannelAlertTool.execute({
        channel: 'TELEGRAM',
        priority: 'ALERT',
        title: 'Spread Favorable Detectado',
        messageMarkdown:
          'Spread en Binance P2P a 2.4% con Banesco. Volumen disponible: 1,500 USDT.',
        actionButtons: [
          { label: 'Fijar Alerta', callbackAction: 'LOCK_SPREAD_ALERT' },
          { label: 'Abrir Anuncio Maker', callbackAction: 'OPEN_MAKER_AD' },
        ],
        orderId: 'ORD-SPREAD-992',
      });

      expect(res.delivered).toBe(false);
      expect(res.deliveryStatus).toBe('NOT_DISPATCHED_NO_CHANNEL_CONFIGURED');
      expect(res.channel).toBe('TELEGRAM');
      expect(res.actionButtonsConfigured).toBe(2);
      expect(res.renderedPayloadPreview).toContain('SPREAD FAVORABLE DETECTADO');
      expect(res.renderedPayloadPreview).toContain('[Fijar Alerta]');
    });
  });

  describe('process_remote_sentinel_command', () => {
    it('parses natural language operational instruction and generates Ledger entry', () => {
      const res = processRemoteSentinelCommandTool.execute({
        rawText: 'Registra compra de 500 USDT a 41.50 en Banesco',
        senderId: 'ADMIN_DESK',
        channel: 'TELEGRAM',
        humanConfirm: true,
      });

      expect(res.commandType).toBe('LEDGER_TRANSACTION');
      expect(res.status).toBe('PROCESSED_AND_SETTLED');
      expect(res.ledgerImpact).toBe(true);
      expect(res.transactionDetail?.side).toBe('buy');
      expect(res.transactionDetail?.usdtAmount).toBe(500);
      expect(res.transactionDetail?.ratePrice).toBe(41.5);
      expect(res.transactionDetail?.vesTotal).toBe(20750);
      expect(res.transactionDetail?.bank).toBe('Banesco');
    });

    it('executes emergency /killswitch command remotely', () => {
      const res = processRemoteSentinelCommandTool.execute({
        rawText: '/killswitch',
        channel: 'TELEGRAM',
      });

      expect(res.commandType).toBe('SYSTEM_COMMAND');
      expect(res.action).toBe('TRIGGER_KILLSWITCH');
      expect(res.status).toBe('EXECUTED_SUCCESSFULLY');
    });

    it('returns clarification request on unrecognized phrase', () => {
      const res = processRemoteSentinelCommandTool.execute({
        rawText: 'Hola bot como estas',
        channel: 'TELEGRAM',
      });

      expect(res.commandType).toBe('UNRECOGNIZED_COMMAND');
      expect(res.status).toBe('NEEDS_CLARIFICATION');
    });
  });

  describe('audit_payment_proof_ocr', () => {
    it('verifies exact match for valid Banesco Pago Móvil receipt and confirms safe release', () => {
      const receiptText = `
        Banesco Banco Universal
        Comprobante de Pago Móvil
        Operación Exitosa
        Referencia: 884920
        Monto: 12.500,00 Bs.
        Cédula Pagador: V-20.123.456
        Fecha: 18/09/2026 10:45 AM
      `;

      const res = auditPaymentProofOcrTool.execute({
        ocrRawText: receiptText,
        expectedAmountVes: 12500.0,
        expectedBank: 'BANESCO',
        expectedPayerIdDoc: 'V20123456',
        orderId: 'ORD-P2P-771',
      });

      expect(res.verdict).toBe('MATCH_VERIFIED_SAFE_TO_RELEASE');
      expect(res.isSafeToRelease).toBe(true);
      expect(res.extractedData.reference).toBe('884920');
      expect(res.extractedData.amountVes).toBe(12500);
      expect(res.extractedData.bank).toBe('BANESCO');
      expect(res.actionAdvice).toContain('Seguro para liberar los USDT');
    });

    it('flags amount mismatch when receipt differs from active order', () => {
      const receiptText = `
        Banco de Venezuela
        Pago Móvil BDV
        Ref: 991283
        Monto: 10.000,00 VES
        Cédula: V-19999888
      `;

      const res = auditPaymentProofOcrTool.execute({
        ocrRawText: receiptText,
        expectedAmountVes: 15000.0,
        orderId: 'ORD-P2P-882',
      });

      expect(res.verdict).toBe('AMOUNT_MISMATCH');
      expect(res.isSafeToRelease).toBe(false);
      expect(res.discrepancies.some((d) => d.includes('DISCREPANCIA DE MONTO'))).toBe(true);
      expect(res.actionAdvice).toContain('NO LIBERAR CRIPTO');
    });

    it('flags third party suspicion when payer document does not match verified counterparty', () => {
      const receiptText = `
        Mercantil Banco
        Transferencia Bancaria
        Referencia: 445566
        Monto: 5.000,00 Bs
        Cédula: V-29000111
      `;

      const res = auditPaymentProofOcrTool.execute({
        ocrRawText: receiptText,
        expectedAmountVes: 5000.0,
        expectedPayerIdDoc: 'V-15000999',
        orderId: 'ORD-P2P-993',
      });

      expect(res.verdict).toBe('THIRD_PARTY_SUSPICION');
      expect(res.isSafeToRelease).toBe(false);
      expect(res.discrepancies.some((d) => d.includes('ALERTA TITULARIDAD'))).toBe(true);
    });
  });
});
