import assert from 'node:assert/strict';
import test from 'node:test';
import {
  guardianPackageValidationError,
  normalizeGuardianPackages,
} from '../src/lib/guardianValidation.ts';

test('normalizes guardian emails and rejects duplicate identities', () => {
  const normalized = normalizeGuardianPackages([
    { email: ' Guardian@Example.com ', encryptedShare: 'share-a' },
    { email: 'other@example.com', encryptedShare: 'share-b' },
  ]);
  assert.deepEqual(normalized.map((guardian) => guardian.email), [
    'guardian@example.com',
    'other@example.com',
  ]);
  assert.throws(() => normalizeGuardianPackages([
    { email: 'guardian@example.com', encryptedShare: 'share-a' },
    { email: ' GUARDIAN@example.com ', encryptedShare: 'share-b' },
  ]), /Duplicate guardian package/);
});

test('rejects thresholds larger than unique guardian count', () => {
  assert.equal(
    guardianPackageValidationError([
      { email: 'guardian@example.com', encryptedShare: 'share-a' },
      { email: 'other@example.com', encryptedShare: 'share-b' },
    ], 3),
    'threshold cannot exceed the number of unique guardian packages',
  );
  assert.equal(
    guardianPackageValidationError([
      { email: 'guardian@example.com', encryptedShare: 'share-a' },
      { email: ' GUARDIAN@example.com ', encryptedShare: 'share-b' },
    ], 1),
    'guardianPackages must contain unique guardian emails',
  );
  assert.equal(
    guardianPackageValidationError([{ email: 'guardian@example.com', encryptedShare: 'share-a' }], 0),
    'threshold must be a positive integer',
  );
});
