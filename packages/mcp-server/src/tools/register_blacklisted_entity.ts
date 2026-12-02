import {
  RegisterBlacklistedEntityInputSchema,
  type RegisterBlacklistedEntityInput,
} from '../schemas/index.js';
import { getMcpRuntimeBridge } from '../runtime-bridge.js';

export const registerBlacklistedEntityTool = {
  name: 'register_blacklisted_entity',
  description:
    'Registra una nueva contraparte fraudulenta o sospechosa (cédula, teléfono, cuenta o alias) en la lista negra local SQLite. Requiere confirmación humana (Human-in-the-loop).',
  truthfulness: 'BRIDGE' as const,
  inputSchema: RegisterBlacklistedEntityInputSchema,
  execute: (input: RegisterBlacklistedEntityInput) => {
    if (!input.humanConfirm) {
      return {
        status: 'CHALLENGE_REQUIRED',
        persistedToSqlite: false,
        message:
          'Se requiere autorización humana explícita (humanConfirm: true) para asentar una entidad en la lista negra local.',
        pendingEntity: {
          type: input.identifierType,
          value: input.identifierValue,
          category: input.fraudCategory,
        },
        challengeToken: `CHL-BL-${Date.now()}`,
      };
    }

    const normalizedVal = input.identifierValue.trim();
    const riskLevel = (input.riskLevel ?? 'HIGH') as 'CRITICAL' | 'HIGH' | 'MEDIUM';
    const bridge = getMcpRuntimeBridge();

    if (bridge?.addBlacklistEntry) {
      const saved = bridge.addBlacklistEntry({
        identifierType: input.identifierType,
        identifierValue: normalizedVal,
        counterpartyName: input.counterpartyName,
        fraudCategory: input.fraudCategory,
        riskLevel,
        incidentNotes: input.incidentNotes,
      });

      return {
        status: 'REGISTERED_SUCCESSFULLY',
        persistedToSqlite: saved.persisted,
        storageMode: 'SQLITE_WAL' as const,
        blacklistEntryId: `BL-SQLITE-${saved.id}`,
        identifierType: input.identifierType,
        identifierValue: normalizedVal,
        counterpartyName: input.counterpartyName ?? 'Desconocido',
        fraudCategory: input.fraudCategory,
        riskLevel,
        incidentNotes: input.incidentNotes ?? 'Reportado desde consola institucional.',
        registeredAt: new Date().toISOString(),
        actionSummary: `La entidad ${input.identifierType}: ${normalizedVal} fue persistida en SQLite (ID #${saved.id}) para bloqueo automático en futuras operaciones.`,
      };
    }

    return {
      status: 'NOT_PERSISTED_NO_DB_BRIDGE',
      persistedToSqlite: false,
      storageMode: 'NO_SQLITE_BRIDGE' as const,
      blacklistEntryId: null,
      identifierType: input.identifierType,
      identifierValue: normalizedVal,
      counterpartyName: input.counterpartyName ?? 'Desconocido',
      fraudCategory: input.fraudCategory,
      riskLevel,
      incidentNotes: input.incidentNotes ?? 'Reportado desde consola institucional.',
      registeredAt: new Date().toISOString(),
      actionSummary: `No se persistió ${input.identifierType}: ${normalizedVal} porque no hay puente SQLite activo (fail-closed). Ejecute desde el Host Electron.`,
    };
  },
};
