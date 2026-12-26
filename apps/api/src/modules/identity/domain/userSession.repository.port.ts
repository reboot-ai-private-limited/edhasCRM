import type { TransactionContext } from '@/shared/db/transaction.port.js';
import type { RevokedReason, UserSession } from './userSession.entity.js';

export interface UserSessionRepositoryPort {
  create(input: Omit<UserSession, 'id' | 'revokedAt' | 'revokedReason'>): Promise<UserSession>;
  findActiveByDeviceId(userId: string, deviceId: string): Promise<UserSession | null>;
  /** Latest active session per device, for the Admin device list. */
  findActiveForUser(userId: string): Promise<UserSession[]>;
  countActive(userId: string): Promise<number>;
  /** Sessions Admin or a password reset ended since `since`, to refuse their access tokens again after a restart. Optional for older fakes. */
  listForcedOutSince?(since: Date): Promise<Array<{ userId: string; deviceId: string; revokedAt: Date }>>;
  findByRefreshTokenHash(hash: string): Promise<UserSession | null>;
  revoke(sessionId: string, reason: RevokedReason): Promise<void>;
  revokeAllForUser(userId: string, reason: RevokedReason): Promise<void>;
  /** Every live session of the user except `keepSessionId` (omit it to end them all). */
  revokeOthersForUser(userId: string, keepSessionId: string | null, reason: RevokedReason): Promise<void>;
  revokeActiveForDevice(
    userId: string,
    deviceId: string,
    reason: RevokedReason,
    ctx?: TransactionContext,
  ): Promise<void>;
}
