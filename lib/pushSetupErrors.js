import { errorMessage } from './errors'

export function pushSetupError(stage, error, platform) {
  const code = String(error?.code || '')
  const message = String(error?.message || '')
  let text
  if (stage === 'token') {
    if (platform === 'android' && /FirebaseApp|Firebase.*initializ|google.services|Default Firebase|MISSING_INSTANCEID_SERVICE/i.test(message)) {
      text = 'This Android build is missing its Firebase configuration. Ask the app administrator to configure Firebase and create a new build.'
    } else if (code === 'ERR_NOTIFICATIONS_NETWORK_ERROR' || /network|failed to fetch|offline|timeout/i.test(message)) {
      text = 'Could not reach the notification service. Check your internet connection and try again.'
    } else {
      text = 'The phone could not register for push notifications. Check your device connection and the app’s push notification setup.'
    }
  } else if (stage === 'registration') {
    text = errorMessage(error, 'The phone registered with Expo, but the app could not save this device. Check your connection and database setup.')
  } else {
    text = 'Could not check notification permission. Check your phone settings and try again.'
  }
  const result = new Error(text)
  result.name = 'PushSetupError'
  return result
}
