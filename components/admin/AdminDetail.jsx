import { Pressable, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { C, ui } from '../AppUI'
import { personName } from '../../lib/admin'
import { RestrictionBadge, VerificationBadge } from './AdminBadges'

export function DetailSection({ title, children }) {
  return <View style={{ marginBottom: 16 }}>
    <Text accessibilityRole="header" style={[ui.heading, { fontSize: 17, marginBottom: 8 }]}>{title}</Text>
    <View style={[ui.card, { padding: 15, marginBottom: 0 }]}>{children}</View>
  </View>
}

export function Fact({ label, value }) {
  return <View style={{ marginTop: 8 }}>
    <Text style={[ui.muted, { fontSize: 12 }]}>{label}</Text>
    <Text selectable style={{ color: C.text, fontSize: 15, fontWeight: '600', marginTop: 2 }}>{value || 'Not available'}</Text>
  </View>
}

// A compact account row. The whole row opens the account, so screens do not
// need a separate "Open account" button next to every participant.
export function PersonRow({ label, person, onPress, last = false }) {
  const openable = !!person && !!onPress
  return <Pressable
    accessibilityRole={openable ? 'button' : undefined}
    accessibilityLabel={openable ? `Open ${label ? label.toLowerCase() : 'account'} account: ${personName(person)}` : undefined}
    disabled={!openable}
    onPress={onPress}
    style={({ pressed }) => ({
      minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10,
      borderBottomWidth: last ? 0 : 1, borderBottomColor: C.line,
      backgroundColor: pressed ? C.group : 'transparent',
    })}
  >
    <View style={{ flex: 1, minWidth: 0 }}>
      {!!label && <Text style={[ui.muted, { fontSize: 11, fontWeight: '700', textTransform: 'uppercase' }]}>{label}</Text>}
      {person ? <>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '700', marginTop: label ? 3 : 0 }} numberOfLines={1}>{personName(person)}</Text>
        {(person.restriction_level && person.restriction_level !== 'none') || !person.verified ? <View style={[ui.row, { gap: 6, flexWrap: 'wrap', marginTop: 5 }]}><RestrictionBadge level={person.restriction_level} /><VerificationBadge verified={person.verified} /></View> : null}
      </> : <Text style={[ui.muted, { marginTop: 4 }]}>The account is no longer available.</Text>}
    </View>
    {openable && <Ionicons name="chevron-forward" size={19} color={C.muted} />}
  </Pressable>
}
