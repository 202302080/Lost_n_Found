import { Badge } from '../AppUI'
import { bugSeverityLabel, bugStatusLabel, casePriorityLabel, caseSourceLabel, caseStatusLabel, claimStatusLabel, itemStatusLabel, itemTypeLabel, restrictionLevelLabel } from '../../lib/admin'

export function CaseStatusBadge({ status }) {
  return <Badge label={caseStatusLabel[status] || status || 'Unknown'} tone={status === 'resolved' ? 'green' : status === 'in_review' ? 'orange' : 'grey'} />
}

export function CasePriorityBadge({ priority, status }) {
  if (status === 'resolved') return null
  const tone = priority === 'urgent' ? 'red' : priority === 'high' ? 'orange' : priority === 'normal' ? 'green' : 'grey'
  return <Badge label={`${casePriorityLabel[priority] || priority || 'Normal'} priority`} tone={tone} />
}

export function CaseSourceBadge({ source }) {
  return <Badge label={caseSourceLabel[source] || source || 'Case'} tone="green" />
}

export function AdminRoleBadge({ admin }) {
  return admin ? <Badge label="Administrator" tone="green" /> : null
}

export function RestrictionBadge({ level }) {
  if (!level || level === 'none') return null
  return <Badge label={restrictionLevelLabel[level] || level} tone={level === 'suspended' ? 'red' : 'orange'} />
}

export function VerificationBadge({ verified }) {
  return verified ? null : <Badge label="Unverified" tone="grey" />
}

export function ItemTypeBadge({ type }) {
  return <Badge label={itemTypeLabel[type] || type || 'Item'} tone={type === 'found' ? 'green' : 'orange'} />
}

export function ItemStatusBadge({ status }) {
  return <Badge label={itemStatusLabel[status] || status || 'Unknown'} tone={status === 'returned' ? 'grey' : 'green'} />
}

export function ClaimStatusBadge({ status }) {
  const tone = status === 'accepted' || status === 'completed' ? 'green'
    : status === 'pending' ? 'orange'
      : status === 'rejected' ? 'red' : 'grey'
  return <Badge label={claimStatusLabel[status] || status || 'Unknown'} tone={tone} />
}

export function HiddenBadge({ hidden }) {
  return hidden ? <Badge label="Hidden" tone="red" /> : null
}

export function HiddenResponseBadge({ hidden }) {
  return hidden ? <Badge label="Response hidden" tone="red" /> : null
}

export function ReportCountBadge({ count }) {
  const value = Number(count) || 0
  return value > 0 ? <Badge label={`${value} report${value === 1 ? '' : 's'}`} tone="red" /> : null
}

export function BugStatusBadge({ status }) {
  const tone = status === 'resolved' ? 'green' : status === 'in_progress' ? 'orange' : status === 'closed' ? 'grey' : 'red'
  return <Badge label={bugStatusLabel[status] || status || 'Open'} tone={tone} />
}

export function BugSeverityBadge({ severity }) {
  const tone = severity === 'critical' ? 'red' : severity === 'high' ? 'orange' : severity === 'normal' ? 'green' : 'grey'
  return <Badge label={bugSeverityLabel[severity] || severity || 'Normal'} tone={tone} />
}
