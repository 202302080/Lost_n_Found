// A browser tab keeps the code only for its current session.
const keyFor = (userId, claimId) => `handover.${userId}.${claimId}`
export async function readHandoverCode(userId, claimId) {
  const value = globalThis.sessionStorage?.getItem(keyFor(userId, claimId))
  return value ? JSON.parse(value) : null
}
export async function writeHandoverCode(userId, claimId, value) {
  if (!globalThis.sessionStorage) throw new Error('Session storage is unavailable')
  globalThis.sessionStorage.setItem(keyFor(userId, claimId), JSON.stringify(value))
}
export async function clearHandoverCode(userId, claimId) {
  globalThis.sessionStorage?.removeItem(keyFor(userId, claimId))
}
