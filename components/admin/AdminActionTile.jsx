import { Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { C, ui } from '../AppUI'

export default function AdminActionTile({ icon, title, subtitle, onPress }) {
  const label = `${title}. ${subtitle}`
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !onPress }} disabled={!onPress} onPress={onPress}
    style={[ui.card, { flexGrow: 1, flexBasis: 150, minWidth: 150, padding: 14, marginBottom: 0, opacity: onPress ? 1 : 0.72 }]}>
    <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
      <Ionicons name={icon} size={20} color={C.green} />
      <Ionicons name="chevron-forward" size={17} color={C.muted} />
    </View>
    <Text style={{ color: C.text, fontWeight: '600', fontSize: 14, marginTop: 10 }}>{title}</Text>
    <Text style={[ui.muted, { fontSize: 12, lineHeight: 17, marginTop: 3 }]} numberOfLines={2}>{subtitle}</Text>
  </TouchableOpacity>
}
