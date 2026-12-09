export const CASE_STATUSES = ['submitted', 'in_review', 'resolved']
export const CASE_PRIORITIES = ['low', 'normal', 'high', 'urgent']
export const CASE_SOURCES = ['post_report', 'chat_report', 'handover_appeal']
export const CASE_OUTCOMES = ['no_action', 'information_provided', 'content_hidden', 'account_restricted', 'account_suspended', 'escalated', 'duplicate', 'other']
export const RESTRICTION_KINDS = ['warning', 'limited', 'suspended']
export const ITEM_TYPES = ['lost', 'found']
export const ITEM_STATUSES = ['active', 'returned']
export const CLAIM_STATUSES = ['pending', 'accepted', 'completed', 'rejected', 'cancelled']
export const BUG_STATUSES = ['open', 'in_progress', 'resolved', 'closed']
export const BUG_SEVERITIES = ['low', 'normal', 'high', 'critical']
export const BUG_CATEGORIES = ['ui_layout', 'notifications', 'messaging', 'posts', 'account', 'performance', 'other']

export const bugStatusLabel = {
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
  closed: 'Closed',
}
export const bugSeverityLabel = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  critical: 'Critical',
}
export const bugCategoryLabel = {
  ui_layout: 'UI / Display',
  notifications: 'Notifications',
  messaging: 'Chat & Requests',
  posts: 'Posts & Search',
  account: 'Account & Sign-in',
  performance: 'Crash / Slowness',
  other: 'Other',
}

export const caseStatusLabel = { submitted: 'Submitted', in_review: 'In review', resolved: 'Resolved' }
export const casePriorityLabel = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' }
export const caseSourceLabel = { post_report: 'Post report', chat_report: 'Response report', handover_appeal: 'Handover review' }
export const caseOutcomeLabel = {
  no_action: 'No action needed',
  information_provided: 'Information provided',
  content_hidden: 'Content hidden',
  account_restricted: 'Account restricted',
  account_suspended: 'Account suspended',
  escalated: 'Escalated',
  duplicate: 'Duplicate',
  other: 'Other',
}
export const restrictionKindLabel = { warning: 'Warning', limited: 'Limited', suspended: 'Suspended' }
export const restrictionLevelLabel = { none: 'No restriction', limited: 'Limited', suspended: 'Suspended' }

// Converts the optional date/time fields into the timestamp accepted by
// admin_restrict_account. A blank date means the restriction has no end date.
export function restrictionEndIso({ date, time } = {}) {
  if (!date) return null
  const [year, month, day] = date.split('-').map(Number)
  const [hours, minutes] = (time || '23:59').split(':').map(Number)
  const value = new Date(year, month - 1, day, hours, minutes, 0, 0)
  if (!Number.isFinite(value.getTime())) throw new Error('Choose a valid end date.')
  if (value <= new Date()) throw new Error('Choose a future end date.')
  return value.toISOString()
}
export const itemTypeLabel = { lost: 'Lost', found: 'Found' }
export const itemStatusLabel = { active: 'Active', returned: 'Returned' }
export const claimStatusLabel = { pending: 'Pending', accepted: 'Accepted', completed: 'Completed', rejected: 'Rejected', cancelled: 'Cancelled' }
export const USER_FILTERS = ['admins', 'restricted', 'suspended', 'unverified']
export const userFilterLabel = {
  all: 'All accounts',
  admins: 'Administrators',
  restricted: 'Restricted',
  suspended: 'Suspended',
  unverified: 'Unverified',
}
export const auditActionLabel = {
  case_contact_viewed: 'Contact details viewed',
  note_added: 'Internal note added',
  reporter_replied: 'Reporter replied to',
  case_updated: 'Case updated',
  content_hidden: 'Content hidden',
  content_restored: 'Content restored',
  account_restricted: 'Account restricted',
  account_restriction_lifted: 'Restriction lifted',
  sessions_revoked: 'Sessions signed out',
  admin_granted: 'Administrator access granted',
  admin_revoked: 'Administrator access revoked',
  item_contact_viewed: 'Item contact details viewed',
  bug_report_updated: 'Bug report updated',
}
// Stored audit rows use these values. Older or imported rows may still use the
// aliases below; audit history is never rewritten, so the app maps both.
export const AUDIT_ENTITY_TYPES = ['moderation_case', 'post', 'claim', 'profile', 'bug_report']
export const auditEntityTypeLabel = {
  moderation_case: 'Case',
  post: 'Item',
  claim: 'Request',
  profile: 'Account',
  claim_message: 'Message',
  bug_report: 'Bug report',
}
const AUDIT_ENTITY_ALIAS = { user: 'profile', post_claim: 'claim' }

export function auditEntityKey(entityType) {
  return AUDIT_ENTITY_ALIAS[entityType] || entityType || ''
}

export function auditEntityLabel(entityType) {
  const key = auditEntityKey(entityType)
  return auditEntityTypeLabel[key] || entityType || 'Record'
}

export function auditTargetRoute(entry) {
  if (!entry) return null
  if (entry.case_id) return `/(dashboard)/admin/case/${entry.case_id}`
  const key = auditEntityKey(entry.entity_type)
  if (key === 'moderation_case' && entry.entity_id) return `/(dashboard)/admin/case/${entry.entity_id}`
  if (key === 'profile' && entry.entity_id) return `/(dashboard)/admin/users/${entry.entity_id}`
  if (key === 'post' && entry.entity_id) return `/(dashboard)/admin/items/${entry.entity_id}`
  if (key === 'claim' && entry.entity_id) return `/(dashboard)/admin/requests/${entry.entity_id}`
  if (key === 'bug_report' && entry.entity_id) return `/(dashboard)/admin/bugs/${entry.entity_id}`
  return null
}

export function personName(person, fallback = 'CVSU user') {
  const name = [person?.first_name, person?.last_name].filter(Boolean).join(' ').trim()
  return name || fallback
}

export function caseSubject(source, claim) {
  if (source?.kind === 'post_report') return source.post?.item || 'Reported post'
  if (source?.kind === 'chat_report') return claim?.post_item || 'Reported response'
  if (source?.kind === 'handover_appeal') return claim?.post_item || 'Handover review'
  return claim?.post_item || 'Moderation case'
}

export function isCaseContentHidden(source) {
  if (source?.kind === 'post_report') return !!source.post?.hidden_at
  if (source?.kind === 'chat_report') return !!source.content_hidden_at
  return false
}
