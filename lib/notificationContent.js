const fallback = {
  request_created: ['New request', 'Someone responded to your post.'],
  request_accepted: ['Request accepted', 'Your request was accepted.'],
  request_declined: ['Request declined', 'Your request was declined.'],
  request_cancelled: ['Request cancelled', 'A request or handover was cancelled.'],
  handover_confirmed: ['Handover confirmed', 'The other person confirmed the handover.'],
  handover_completed: ['Item returned', 'Both participants confirmed the handover.'],
  message_received: ['New private message', 'You have a new message in a request.'],
  reopen_requested: ['Reopen request', 'The other participant would like to reopen your cancelled request.'],
  reopen_accepted: ['Request reopened', 'The other participant agreed to reopen the handover.'],
  reopen_declined: ['Reopening declined', 'The other participant declined to reopen the request.'],
  report_reply: ['Administrator reply', 'An administrator replied to your report.'],
  report_status_changed: ['Report update', 'The status of your report changed.'],
  moderation_case_created: ['New moderation case', 'A new report is waiting for review.'],
  content_hidden: ['Content hidden', 'An administrator hid your content for not following the community guidelines.'],
  content_restored: ['Content restored', 'An administrator restored your hidden content.'],
  account_warned: ['Account warning', 'An administrator sent a warning about your account.'],
  account_restricted: ['Account restricted', 'An administrator restricted your account. Open your profile to review your access.'],
  account_restriction_lifted: ['Restriction lifted', 'An administrator restored your account access.'],
  bug_report_created: ['New bug report', 'A user submitted a system bug report for review.'],
  bug_report_updated: ['Bug report update', 'An administrator updated your bug report.'],
}

export function notificationContent(notification, userId) {
  const generic = fallback[notification.kind] || ['Request update', 'Open to view this update.']
  const claim = notification.claim
  const item = claim?.posts?.item?.trim()
  if (!item) return generic
  const other = userId === claim.poster_id ? claim.requester : claim.poster
  const name = [other?.first_name, other?.last_name].filter(Boolean).join(' ').trim() || 'The other person'
  const subject = `“${item}”`
  const descriptions = {
    request_created: `${name} responded to your ${claim.posts.type === 'found' ? 'found' : 'lost'} item post ${subject}.`,
    request_accepted: `${name} accepted your request for ${subject}.`,
    request_declined: `${name} declined your request for ${subject}.`,
    request_cancelled: `A request or handover for ${subject} was cancelled.`,
    handover_confirmed: `${name} confirmed the handover for ${subject}.`,
    handover_completed: `Both participants confirmed the return of ${subject}.`,
    message_received: `${name} sent you a message about ${subject}.`,
    reopen_requested: `${name} would like to reopen the cancelled request for ${subject}.`,
    reopen_accepted: `${name} agreed to reopen the handover for ${subject}.`,
    reopen_declined: `${name} declined to reopen the request for ${subject}.`,
    report_reply: `An administrator replied about your report for ${subject}.`,
    report_status_changed: `The report about ${subject} was updated.`,
    moderation_case_created: `A report about ${subject} needs administrator review.`,
    content_hidden: `An administrator hid your content for ${subject}.`,
    content_restored: `An administrator restored your content for ${subject}.`,
  }
  return [generic[0], descriptions[notification.kind] || generic[1]]
}
