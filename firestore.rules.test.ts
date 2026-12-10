/**
 * Security Rule Verification Matrix for Renewly (Dirty Dozen Payloads).
 * Run with Firebase Emulator Suite when testing rules locally.
 */

export const DIRTY_DOZEN_TEST_CASES = [
  { id: 1, name: 'Unauthenticated read/write', path: '/users/uid1/renewals/r1', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unverified email token write', path: '/users/uid1', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Cross-tenant list/get', path: '/users/uid1/renewals', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Identity spoofing ownerId != auth.uid', path: '/users/uid1/renewals/r1', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Self-assigned paid plan on create', path: '/users/uid1', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Self-assigned paid plan on update', path: '/users/uid1', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Shadow field injection (isVerified)', path: '/users/uid1/renewals/r1', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Path ID poisoning', path: '/users/uid1/renewals/bad$id!', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Oversized notes string (>500 chars)', path: '/users/uid1/renewals/r1', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Negative or non-numeric price', path: '/users/uid1/renewals/r1', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Client-forged createdAt/updatedAt timestamp', path: '/users/uid1/renewals/r1', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Immutable ownerId/createdAt mutation on update', path: '/users/uid1/renewals/r1', expected: 'PERMISSION_DENIED' },
] as const;
