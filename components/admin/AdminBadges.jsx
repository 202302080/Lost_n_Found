import { Text, View } from 'react-native'
import { casePriorityLabel, caseSourceLabel, caseStatusLabel } from '../../lib/admin'

const tones = {
  green: { bg: '#e5ecd9', fg: '#205733' },
  orange: { bg: '#ffdfc7', fg: '#8b390d' },
  red: { bg: '#f4d9d6', fg: '#a63429' },
  grey: { bg: '#ececea', fg: '#555a54' },
}

function Badge({ label, tone = 'grey' }) {
  const style = tones[tone] || tones.grey
  return <View style={{ backgroundColor: style.bg, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 7, alignSelf: 'flex-start' }}><Text style={{ fontSize: 11, fontWeight: '700', color: style.fg }}>{label.toUpperCase()}</Text></View>
}

export function CaseStatusBadge({ status }) {
  return <Badge label={caseStatusLabel[status] || status || 'Unknown'} tone={status === 'resolved' ? 'green' : status === 'in_review' ? 'orange' : 'grey'} />
}

export function CasePriorityBadge({ priority }) {
  const tone = priority === 'urgent' ? 'red' : priority === 'high' ? 'orange' : priority === 'normal' ? 'green' : 'grey'
  return <Badge label={`${casePriorityLabel[priority] || priority || 'Normal'} priority`} tone={tone} />
}

export function CaseSourceBadge({ source }) {
  return <Badge label={caseSourceLabel[source] || source || 'Case'} tone="green" />
}
