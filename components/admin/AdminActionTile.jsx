import { Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { C, ui } from '../AppUI'

export default function AdminActionTile({ icon, title, subtitle, onPress, badge }) {
  const label = `${title}. ${subtitle}${badge ? `. ${badge}` : ''}`
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !onPress }} disabled={!onPress} onPress={onPress}
    style={[ui.card, { flexGrow: 1, flexBasis: 150, minWidth: 150, padding: 14, marginBottom: 0, opacity: onPress ? 1 : 0.72 }]}>
    <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'flex-start' }]}>
      <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={19} color={C.green} /></View>
      {badge ? <View style={{ backgroundColor: '#ececea', borderRadius: 7, paddingHorizontal: 7, paddingVertical: 3 }}><Text style={{ fontSize: 10, fontWeight: '700', color: C.muted }}>{badge}</Text></View> : <Ionicons name="chevron-forward" size={17} color={C.muted} />}
    </View>
    <Text style={{ color: C.text, fontWeight: '700', fontSize: 14, marginTop: 10 }}>{title}</Text>
    <Text style={[ui.muted, { fontSize: 12, lineHeight: 17, marginTop: 3 }]} numberOfLines={2}>{subtitle}</Text>
  </TouchableOpacity>
}
