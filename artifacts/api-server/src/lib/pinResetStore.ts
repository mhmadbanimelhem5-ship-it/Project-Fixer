/**
 * pinResetStore.ts — PostgreSQL-backed store for PIN reset via guardian quorum.
 *
 * Reuses the same tables as absence protocol:
 *   absence_requests         — one row per PIN-reset request
 *   absence_guardian_decisions — one row per guardian per request (vote token + result)
 *
 * Distinguishes PIN-reset from absence by setting beneficiaryEmail = '' (empty string).
 */

import crypto from 'crypto';
import { db } from '@workspace/db';
import {
  absenceRequestsTable,
  absenceGuardianDecisionsTable,
} from '@workspace/db';
import { eq, and, or, desc, isNull, lt } from 'drizzle-orm';
import { normalizeGuardianPackages } from './guardianValidation';

export type PinResetStatus =
  | 'pending_guardian_vote'
  | 'approved'
  | 'rejected'
  | 'expired'
  | 'completed';

export interface PinResetRequest {
  id: number;
  ownerEmail: string;
  ownerName: string;
  requestedAt: number;
  status: PinResetStatus;
  expiresAt: number;
  guardianVoteStartedAt: number | null;
  completedAt: number | null;
}

const PIN_RESET_EXPIRY_MS = 72 * 60 * 60 * 1000; // 72 hours

// ── Create / lookup ───────────────────────────────────────────────────────────

/**
 * Create a new PIN-reset request, or return the existing active one if it exists.
 * beneficiaryEmail is set to '' (empty string) to distinguish from absence requests.
 */
export async function createOrReusePinResetRequest(
  ownerEmail: string,
  ownerName: string,
): Promise<PinResetRequest> {
  const oKey = ownerEmail.toLowerCase();
  const now = Date.now();

  // Expire stale active requests before looking for one to reuse. This also
  // releases the database-level active-request uniqueness slot.
  await db
    .update(absenceRequestsTable)
    .set({ status: 'expired', completedAt: now })
    .where(
      and(
        eq(absenceRequestsTable.ownerEmail, oKey),
        eq(absenceRequestsTable.beneficiaryEmail, ''),
        or(
          eq(absenceRequestsTable.status, 'pending_guardian_vote'),
          eq(absenceRequestsTable.status, 'pending_owner'),
        ),
        lt(absenceRequestsTable.requestedAt, now - PIN_RESET_EXPIRY_MS),
      ),
    );

  // Reuse any existing non-terminal request to prevent duplicate active requests.
  const existing = await db
    .select()
    .from(absenceRequestsTable)
    .where(
      and(
        eq(absenceRequestsTable.ownerEmail, oKey),
        eq(absenceRequestsTable.beneficiaryEmail, ''), // PIN-reset marker
        or(
          eq(absenceRequestsTable.status, 'pending_guardian_vote'),
          eq(absenceRequestsTable.status, 'pending_owner'), // fallback for edge cases
        ),
      ),
    )
    .orderBy(desc(absenceRequestsTable.requestedAt))
    .limit(1);

  if (existing[0]) return existing[0] as unknown as PinResetRequest;

  const expiresAt = now + PIN_RESET_EXPIRY_MS;
  let rows;
  try {
    rows = await db
      .insert(absenceRequestsTable)
      .values({
        ownerEmail: oKey,
        beneficiaryEmail: '', // PIN-reset marker
        beneficiaryName: '',
        ownerName,
        requestedAt: now,
        status: 'pending_guardian_vote',
        ownerNotifCount: 0,
        ownerAliveToken: null,
      })
      .returning();
  } catch (error) {
    // The partial unique index serializes concurrent active requests. If a
    // concurrent request won the race, return that existing request instead
    // of surfacing a duplicate-request error to the caller.
    if ((error as { code?: string })?.code !== '23505') throw error;
    const concurrent = await db
      .select()
      .from(absenceRequestsTable)
      .where(
        and(
          eq(absenceRequestsTable.ownerEmail, oKey),
          eq(absenceRequestsTable.beneficiaryEmail, ''),
          or(
            eq(absenceRequestsTable.status, 'pending_guardian_vote'),
            eq(absenceRequestsTable.status, 'pending_owner'),
          ),
        ),
      )
      .orderBy(desc(absenceRequestsTable.requestedAt))
      .limit(1);
    if (concurrent[0]) return concurrent[0] as unknown as PinResetRequest;
    throw error;
  }

  return {
    ...(rows[0] as unknown as PinResetRequest),
    expiresAt,
  };
}

/** Fetch the most recent PIN-reset request for an owner. */
export async function getLatestPinResetRequest(ownerEmail: string): Promise<PinResetRequest | null> {
  const rows = await db
    .select()
    .from(absenceRequestsTable)
    .where(
      and(
        eq(absenceRequestsTable.ownerEmail, ownerEmail.toLowerCase()),
        eq(absenceRequestsTable.beneficiaryEmail, ''), // PIN-reset marker
      ),
    )
    .orderBy(desc(absenceRequestsTable.requestedAt))
    .limit(1);

  if (!rows[0]) return null;

  const req = rows[0] as unknown as PinResetRequest;
  return {
    ...req,
    expiresAt: req.requestedAt + PIN_RESET_EXPIRY_MS,
  };
}

// ── State transitions ─────────────────────────────────────────────────────────

/** Transition to guardian voting phase (idempotent, conditional on current state). */
export async function startGuardianVote(requestId: number): Promise<boolean> {
  const result = await db
    .update(absenceRequestsTable)
    .set({ status: 'pending_guardian_vote', guardianVoteStartedAt: Date.now() })
    .where(
      and(
        eq(absenceRequestsTable.id, requestId),
        or(
          eq(absenceRequestsTable.status, 'pending_owner'),
          eq(absenceRequestsTable.status, 'pending_guardian_vote'),
        ),
      ),
    )
    .returning();

  return result.length > 0;
}

/**
 * Apply a PIN-reset lifecycle transition, only from its valid previous state:
 *   pending_guardian_vote -> approved | rejected | expired
 *   approved              -> completed
 * Returns true only when exactly the conditional row was updated.
 */
export async function completePinResetRequest(
  requestId: number,
  outcome: 'approved' | 'rejected' | 'expired' | 'completed',
): Promise<boolean> {
  const expectedStatus = outcome === 'completed' ? 'approved' : 'pending_guardian_vote';

  const result = await db
    .update(absenceRequestsTable)
    .set({ status: outcome, completedAt: Date.now() })
    .where(
      and(
        eq(absenceRequestsTable.id, requestId),
        eq(absenceRequestsTable.status, expectedStatus),
      ),
    )
    .returning();

  return result.length > 0;
}

// ── Guardian decisions ────────────────────────────────────────────────────────

/** Store guardian vote tokens before sending emails. */
export async function createGuardianDecisionSlots(
  requestId: number,
  guardianEmails: string[],
): Promise<Map<string, string>> {
  const tokenMap = new Map<string, string>();
  const normalizedGuardians = normalizeGuardianPackages(
    guardianEmails.map((email) => ({ email, encryptedShare: '' })),
  );

  for (const { email: guardianKey } of normalizedGuardians) {
    const token = crypto.randomBytes(32).toString('hex');

    await db
      .insert(absenceGuardianDecisionsTable)
      .values({
        requestId,
        guardianEmail: guardianKey,
        voteToken: token,
        decision: null,
        decidedAt: null,
      })
      .onConflictDoNothing();

    // Always read back the persisted token to guarantee the returned token
    // matches what was actually stored in the database.
    const persisted = await db
      .select()
      .from(absenceGuardianDecisionsTable)
      .where(
        and(
          eq(absenceGuardianDecisionsTable.requestId, requestId),
          eq(absenceGuardianDecisionsTable.guardianEmail, guardianKey),
        ),
      )
      .limit(1);

    if (!persisted[0]) {
      throw new Error(
        `Failed to persist guardian decision slot for ${guardianKey} on request ${requestId}`,
      );
    }

    tokenMap.set(guardianKey, persisted[0].voteToken);
  }

  return tokenMap;
}

/** Find a guardian decision slot by vote token. */
export async function getDecisionByToken(token: string): Promise<{
  requestId: number;
  guardianEmail: string;
  decision: string | null;
} | null> {
  const rows = await db
    .select()
    .from(absenceGuardianDecisionsTable)
    .where(eq(absenceGuardianDecisionsTable.voteToken, token))
    .limit(1);

  return rows[0]
    ? {
        requestId: rows[0].requestId,
        guardianEmail: rows[0].guardianEmail,
        decision: rows[0].decision,
      }
    : null;
}

/** Record a guardian's vote. Returns true if the vote was recorded, false if already decided. */
export async function recordGuardianDecision(
  requestId: number,
  guardianEmail: string,
  decision: 'approve' | 'reject',
): Promise<boolean> {
  const result = await db
    .update(absenceGuardianDecisionsTable)
    .set({ decision, decidedAt: Date.now() })
    .where(
      and(
        eq(absenceGuardianDecisionsTable.requestId, requestId),
        eq(absenceGuardianDecisionsTable.guardianEmail, guardianEmail.toLowerCase()),
        isNull(absenceGuardianDecisionsTable.decision),
      ),
    )
    .returning();

  return result.length > 0;
}

/** Fetch a single PIN-reset request by primary key. */
export async function getPinResetRequestById(id: number): Promise<PinResetRequest | null> {
  const rows = await db
    .select()
    .from(absenceRequestsTable)
    .where(eq(absenceRequestsTable.id, id))
    .limit(1);

  if (!rows[0]) return null;

  const req = rows[0] as unknown as PinResetRequest;
  return {
    ...req,
    expiresAt: req.requestedAt + PIN_RESET_EXPIRY_MS,
  };
}

/** Count how many guardians approved for a given request. */
export async function countApprovals(requestId: number): Promise<number> {
  const rows = await db
    .select()
    .from(absenceGuardianDecisionsTable)
    .where(
      and(
        eq(absenceGuardianDecisionsTable.requestId, requestId),
        eq(absenceGuardianDecisionsTable.decision, 'approve'),
      ),
    );

  return rows.length;
}

/** Fetch all guardian decisions for a request. */
export async function getGuardianDecisions(requestId: number): Promise<Array<{
  guardianEmail: string;
  decision: string | null;
  decidedAt: number | null;
}>> {
  const rows = await db
    .select()
    .from(absenceGuardianDecisionsTable)
    .where(eq(absenceGuardianDecisionsTable.requestId, requestId));

  return rows.map(r => ({
    guardianEmail: r.guardianEmail,
    decision: r.decision,
    decidedAt: r.decidedAt,
  }));
}
