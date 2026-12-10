export function errorMessage(error, fallback = 'Something went wrong. Please try again.') {
  const code = error?.code || ''
  const message = String(error?.message || '')
  if (message === 'SAFETY_RATE_LIMIT') {
    const seconds = Number.parseInt(error?.details, 10)
    if (!Number.isFinite(seconds) || seconds <= 0) return 'You have reached the limit for this action. Please wait and try again later.'
    const minutes = Math.ceil(seconds / 60)
    return `You have reached the limit for this action. Try again in about ${minutes < 60 ? `${minutes} minute${minutes === 1 ? '' : 's'}` : `${Math.ceil(minutes / 60)} hour${Math.ceil(minutes / 60) === 1 ? '' : 's'}`}.`
  }
  if (message === 'LOCATION_PIN_REQUIRED') return 'Pin the location on the campus map to save this post.'
  if (message === 'LOCATION_OUTSIDE_CAMPUS') return 'Choose a point inside the CvSU Indang campus.'
  if (message === 'ACTION_NOTE_TOO_LONG') return 'Your message can be up to 500 characters.'
  if (message === 'ACTION_NOTE_BLOCKED') return 'Messages can’t be sent while communication is blocked. Remove your message to continue.'
  if (message === 'ACTION_NOTE_RESTRICTED') return 'Your account can’t send messages right now. Remove your message to continue.'
  if (message === 'REPORT_ALREADY_SUBMITTED') return 'You have already reported this content.'
  if (message === 'CASE_CONFLICT') return 'Another administrator updated this case. Reload to see the latest version.'
  if (message === 'Admin access required.') return 'You do not have administrator access.'
  if (code === 'account_may_exist' || code === 'user_already_exists' || code === 'email_exists') return 'This email may already have an account. Please log in or reset your password.'
  const safeMessages = ['This post is no longer active.', 'A handover is already in progress.', 'This action is not available for this request.', 'Only the poster can reopen a returned post.', 'You cannot respond to your own post.', 'Communication is unavailable for this user.', 'Only cancelled requests can be reopened.', 'An active request already exists for this item.', 'A reopening request is already pending.', 'Please wait 24 hours before requesting to reopen again.', 'This reopening request is unavailable.', 'This request is no longer cancelled.', 'Please wait before generating another handover code.', 'This handover is unavailable.', 'The handover has already been verified.', 'Case not found.', 'Your account is restricted from creating requests.', 'Your account is restricted from sending messages.', 'Your account is restricted from sending requests.', 'Your account is restricted from submitting reports.', 'Your account is restricted from submitting review requests.', 'Your account is suspended.', 'This content is already hidden.', 'This case has no reportable content to hide.', 'There is no hidden content to restore.', 'Choose an outcome before resolving.', 'Choose a restriction type.', 'This restriction was already lifted.', 'Restriction not found.', 'The reporter account is no longer available.', 'Choose another account.', 'Enter a reason between 5 and 1000 characters.', 'A verified CVSU account is required.']
  if (safeMessages.includes(message)) return message
  if (code === '42501') return 'You do not have permission to access this. Check that you are signed in with a verified CVSU account.'
  if (code === '42703' || code === 'PGRST204' || code === 'PGRST202') return 'The app and database are out of sync. The database setup may need updating.'
  if (code === '23505') return 'A request with these details already exists.'
  if (code === 'otp_expired' || code === 'otp_disabled' || /expired|invalid.*token/i.test(message)) return 'That code is invalid or expired. Request a new code and try again.'
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || error?.status === 429) return 'Too many attempts. Please wait a little and try again.'
  if (code === 'invalid_credentials') return 'Incorrect email or password. Please try again.'
  if (code === 'email_not_confirmed') return 'Please verify your CVSU email before signing in.'
  if (code === 'same_password') return 'Choose a password different from your current password.'
  if (code === 'weak_password' || error?.name === 'AuthWeakPasswordError') return 'This password is too weak. Choose a stronger password and try again.'
  if (code === 'session_not_found' || error?.name === 'AuthSessionMissingError') return 'Your recovery session expired. Request a new code and try again.'
  if (/network|failed to fetch|connection|timeout|offline/i.test(message) || error?.name === 'AuthRetryableFetchError') return 'Unable to connect. Check your internet connection and try again.'
  return fallback
}
