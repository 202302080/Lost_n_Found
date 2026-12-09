import { Text, TouchableOpacity, View } from 'react-native'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { C, ui } from './AppUI'

// Messages left with a request action carry a label for that action.
const ACTION_LABELS = {
  accepted: ['checkmark-circle-outline', 'Accepted the request'],
  declined: ['close-circle-outline', 'Declined the request'],
  cancelled: ['ban-outline', 'Cancelled'],
  handover_verified: ['swap-horizontal-outline', 'Confirmed the handover'],
  handover_completed: ['bag-check-outline', 'Confirmed receipt'],
}
export default function MessageBubble({ message, mine, sender, onReport }) {
  return <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '84%', marginBottom: 10, borderRadius: 15, borderWidth: 1, borderColor: mine ? C.sage : C.line, backgroundColor: mine ? C.sage : C.card, paddingHorizontal: 13, paddingVertical: 10 }}>
    <View style={[ui.row, { justifyContent: 'space-between', gap: 12 }]}><Text style={{ color: C.green, fontWeight: '700', fontSize: 12, flexShrink: 1 }}>{sender}</Text>{!!onReport && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Report message" hitSlop={16} onPress={onReport}><MaterialCommunityIcons name="flag-outline" size={17} color={C.muted} /></TouchableOpacity>}</View>
    {!!ACTION_LABELS[message.action_kind] && <View style={[ui.row, { gap: 5, marginTop: 6 }]} accessibilityLabel={`Message with action: ${ACTION_LABELS[message.action_kind][1]}`}><Ionicons name={ACTION_LABELS[message.action_kind][0]} size={14} color={C.muted} /><Text style={[ui.muted, { fontSize: 12, fontWeight: '700' }]}>{ACTION_LABELS[message.action_kind][1]}</Text></View>}
    <Text style={{ color: C.text, lineHeight: 20, marginTop: 5 }}>{message.body}</Text>
    <Text style={[ui.muted, { fontSize: 11, marginTop: 6, textAlign: mine ? 'right' : 'left' }]}>{new Date(message.created_at).toLocaleString()}</Text>
  </View>
}
