-- OTP schema correction: purpose is required to isolate independent flows.
--
-- The original table used owner_email as its sole primary key and therefore
-- cannot represent more than one OTP purpose for an owner. Existing legacy
-- rows have no reliable purpose value. Refuse to migrate such a database
-- rather than guessing, overwriting, or silently dropping those rows.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'otps'
      AND column_name = 'purpose'
  ) THEN
    RAISE EXCEPTION
      'OTP migration aborted: otps.purpose already exists; inspect schema and migration history manually';
  END IF;

  IF EXISTS (SELECT 1 FROM "otps" LIMIT 1) THEN
    RAISE EXCEPTION
      'OTP migration aborted: existing otps rows have no reliable purpose; classify them before migration';
  END IF;
END $$;

ALTER TABLE "otps" ADD COLUMN "purpose" text NOT NULL;
ALTER TABLE "otps" DROP CONSTRAINT "otps_pkey";
ALTER TABLE "otps"
  ADD CONSTRAINT "otps_owner_email_purpose_pk"
  PRIMARY KEY ("owner_email", "purpose");
