/**
 * account.ts — DELETE /api/account
 *
 * Full server-side account deletion (GDPR / Play Store requirement).
 * Identity is derived ONLY from the Clerk session (getAuthenticatedUser);
 * no email/userId is accepted from the client body (F-18 lesson).
 *
 * Deletion order respects FKs: guardian decisions -> absence requests.
 * Sealed vaults are deleted ONLY where the caller is the OWNER — never
 * where the caller is merely a beneficiary of someone else's vault.
 * RevenueCat / app-store subscriptions are NOT touched here.
 * Idempotent: re-running deletes nothing extra and still succeeds.
 */
import { Router, type Request, type Response } from 'express';
import {
  db,
  sealedVaultsTable,
  guardianPackagesTable,
  guardianVotesTable,
  absenceRequestsTable,
  absenceGuardianDecisionsTable,
  inviteTokensTable,
  retryQueueTable,
  otpsTable,
  publicKeysTable,
  subscriptionsTable,
  recoveryEmailsTable,
  userPushTokensTable,
} from '@workspace/db';
import { eq, or, inArray } from 'drizzle-orm';
import { getAuthenticatedUser } from '../middleware/auth';
import { logger } from '../lib/logger';

const router = Router();

router.delete('/', async (req: Request, res: Response) => {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ success: false, error: 'unauthorized' });
    return;
  }
  const email = user.email.trim().toLowerCase();
  const userId = user.id;

  try {
    // 1) Guardian decisions: our votes OR decisions on our own requests (FK child first).
    const ourRequestIds = db
      .select({ id: absenceRequestsTable.id })
      .from(absenceRequestsTable)
      .where(eq(absenceRequestsTable.ownerEmail, email));
    await db
      .delete(absenceGuardianDecisionsTable)
      .where(
        or(
          eq(absenceGuardianDecisionsTable.guardianEmail, email),
          inArray(absenceGuardianDecisionsTable.requestId, ourRequestIds),
        ),
      );

    // 2) Our absence requests.
    await db.delete(absenceRequestsTable).where(eq(absenceRequestsTable.ownerEmail, email));

    // 3) Guardian packages & votes: owned by us OR where we participate.
    await db
      .delete(guardianPackagesTable)
      .where(or(eq(guardianPackagesTable.ownerEmail, email), eq(guardianPackagesTable.guardianEmail, email)));
    await db
      .delete(guardianVotesTable)
      .where(or(eq(guardianVotesTable.ownerEmail, email), eq(guardianVotesTable.guardianEmail, email)));

    // 4) Sealed vaults OWNED by us only (never other owners' vaults).
    await db.delete(sealedVaultsTable).where(eq(sealedVaultsTable.ownerEmail, email));

    // 5) OTPs where we are owner or beneficiary.
    await db
      .delete(otpsTable)
      .where(or(eq(otpsTable.ownerEmail, email), eq(otpsTable.beneficiaryEmail, email)));

    // 6) Invite tokens addressed to us or created by us.
    await db
      .delete(inviteTokensTable)
      .where(or(eq(inviteTokensTable.email, email), inArray(inviteTokensTable.createdBy, [email, userId])));

    // 7) Failed-email retry queue addressed to us.
    await db.delete(retryQueueTable).where(eq(retryQueueTable.recipientEmail, email));

    // 8) Our registered public key.
    await db.delete(publicKeysTable).where(eq(publicKeysTable.email, email));

    // 9) Clerk-userId-keyed rows (subscription mirror, recovery email, push tokens).
    await db.delete(subscriptionsTable).where(eq(subscriptionsTable.userId, userId));
    await db.delete(recoveryEmailsTable).where(eq(recoveryEmailsTable.userId, userId));
    await db.delete(userPushTokensTable).where(eq(userPushTokensTable.userId, userId));

    // No email/PII in logs (F-25).
    logger.info({ userId }, 'account_deleted');
    res.json({ success: true });
  } catch (e) {
    logger.error({ userId }, 'account_delete_failed');
    res.status(500).json({ success: false, error: 'delete_failed' });
  }
});

export default router;