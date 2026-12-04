import * as SecureStore from 'expo-secure-store'

const keyFor = (userId, claimId) => `handover.${userId}.${claimId}`
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }

export async function readHandoverCode(userId, claimId) {
  const value = await SecureStore.getItemAsync(keyFor(userId, claimId), options)
  return value ? JSON.parse(value) : null
}
export async function writeHandoverCode(userId, claimId, value) {
  await SecureStore.setItemAsync(keyFor(userId, claimId), JSON.stringify(value), options)
}
export async function clearHandoverCode(userId, claimId) {
  await SecureStore.deleteItemAsync(keyFor(userId, claimId), options)
}
