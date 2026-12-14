UPDATE absence_requests
SET owner_email = lower(trim(owner_email))
WHERE beneficiary_email = '';
--> statement-breakpoint
UPDATE guardian_packages
SET owner_email = lower(trim(owner_email)),
    guardian_email = lower(trim(guardian_email));
--> statement-breakpoint
WITH ranked_pin_resets AS (
  SELECT
    id,
    row_number() OVER (
      PARTITION BY owner_email
      ORDER BY requested_at DESC, id DESC
    ) AS row_number
  FROM absence_requests
  WHERE beneficiary_email = ''
    AND status IN ('pending_guardian_vote', 'pending_owner')
)
DELETE FROM absence_requests AS requests
USING ranked_pin_resets AS duplicates
WHERE requests.id = duplicates.id
  AND duplicates.row_number > 1;
WITH ranked_guardian_packages AS (
  SELECT
    ctid,
    owner_email,
    guardian_email,
    row_number() OVER (
      PARTITION BY owner_email, lower(trim(guardian_email))
      ORDER BY owner_email, guardian_email
    ) AS row_number
  FROM guardian_packages
)
DELETE FROM guardian_packages AS packages
USING ranked_guardian_packages AS duplicates
WHERE packages.ctid = duplicates.ctid
  AND duplicates.row_number > 1;
--> statement-breakpoint
ALTER TABLE "guardian_packages"
  ADD CONSTRAINT "guardian_packages_owner_email_guardian_email_pk"
  PRIMARY KEY ("owner_email", "guardian_email");
--> statement-breakpoint
CREATE UNIQUE INDEX "absence_requests_active_pin_reset_owner_idx"
  ON "absence_requests" ("owner_email")
  WHERE "beneficiary_email" = ''
    AND "status" IN ('pending_guardian_vote', 'pending_owner');
