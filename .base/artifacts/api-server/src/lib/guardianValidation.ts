export interface GuardianPackageInput {
  email: string;
  encryptedShare: string;
}

export function normalizeGuardianPackages(
  guardianPackages: readonly GuardianPackageInput[],
): GuardianPackageInput[] {
  const seen = new Set<string>();
  return guardianPackages.map((guardian) => {
    const email = guardian.email.trim().toLowerCase();
    if (!email) throw new Error('Guardian email is required');
    if (seen.has(email)) {
      throw new Error(`Duplicate guardian package for ${email}`);
    }
    seen.add(email);
    return { ...guardian, email };
  });
}

export function guardianPackageValidationError(
  guardianPackages: readonly GuardianPackageInput[],
  threshold: number,
): string | null {
  const normalizedEmails = guardianPackages.map((guardian) => guardian.email.trim().toLowerCase());
  if (!Number.isInteger(threshold) || threshold < 1) {
    return 'threshold must be a positive integer';
  }
  if (new Set(normalizedEmails).size !== normalizedEmails.length) {
    return 'guardianPackages must contain unique guardian emails';
  }
  if (threshold > normalizedEmails.length) {
    return 'threshold cannot exceed the number of unique guardian packages';
  }
  return null;
}
