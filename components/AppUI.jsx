import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'

export const C = { bg: '#f9f6f1', card: '#fcfaf7', group: '#f0f0eb', green: '#205733', text: '#191d1c', muted: '#656963', line: '#d6d6d2', orange: '#ffdfc7', sage: '#e5ecd9' }
export const ui = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg }, content: { width: '100%', maxWidth: 620, alignSelf: 'center', paddingHorizontal: 16, paddingBottom: 24 },
  tabHeader: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { fontSize: 24, fontWeight: '700', letterSpacing: -0.3, color: C.text }, heading: { fontSize: 18, fontWeight: '600', color: C.text }, muted: { color: C.muted, fontSize: 14 },
  input: { borderColor: C.line, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, minHeight: 48, paddingVertical: 9, color: C.text, backgroundColor: C.card, fontSize: 15 },
  label: { color: C.text, fontWeight: '600', marginBottom: 6, marginTop: 10 }, button: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: C.green, paddingHorizontal: 16 },
  buttonText: { color: 'white', fontWeight: '700', fontSize: 15 }, outline: { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  card: { backgroundColor: C.card, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#e9e5df', marginBottom: 12 }, row: { flexDirection: 'row', alignItems: 'center' },
  error: { color: '#a63429', fontSize: 14, marginVertical: 8 },
})
const BADGE_TONES = {
  green: { bg: C.sage, fg: C.green },
  orange: { bg: C.orange, fg: '#8b390d' },
  red: { bg: '#f4d9d6', fg: '#a63429' },
  grey: { bg: '#ececea', fg: '#555a54' },
  blue: { bg: '#e2ebf5', fg: '#2a4d74' },
}
export function Badge({ label, type, tone }) {
  const resolved = tone || (type === 'lost' ? 'orange' : type === 'returned' ? 'grey' : 'green')
  const style = BADGE_TONES[resolved] || BADGE_TONES.grey
  return <View style={{ backgroundColor: style.bg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, alignSelf: 'flex-start' }}><Text style={{ fontSize: 11, fontWeight: '600', letterSpacing: 0.3, color: style.fg }}>{String(label || '').toUpperCase()}</Text></View>
}
// Active posts with an accepted request show "In handover" instead of "Active".
export function PostStatusBadge({ post }) {
  if (post.status === 'returned') return <Badge label="returned" type="returned" />
  if (post.handoverInProgress) return <Badge label="in handover" tone="blue" />
  return <Badge label={post.status || 'active'} type={post.status} />
}
export function EmptyState({ icon, title, description, actionLabel, onAction }) {
  return <View style={{ flex: 1, minHeight: 240, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 32 }}>
    {!!icon && <Ionicons name={icon} size={32} color={C.muted} style={{ marginBottom: 12 }} />}
    <Text style={[ui.heading, { fontSize: 18, textAlign: 'center' }]}>{title}</Text>
    {!!description && <Text style={[ui.muted, { textAlign: 'center', lineHeight: 21, marginTop: 6, maxWidth: 320 }]}>{description}</Text>}
    {!!actionLabel && !!onAction && <TouchableOpacity accessibilityRole="button" onPress={onAction} style={[ui.button, { minHeight: 44, marginTop: 18, paddingHorizontal: 24 }]}><Text style={ui.buttonText}>{actionLabel}</Text></TouchableOpacity>}
  </View>
}
export function PostRow({ post, onPress, children, cardStyle }) {
  return <View style={[ui.card, cardStyle]}><TouchableOpacity style={[ui.row, { alignItems: 'center' }]} onPress={onPress} accessibilityRole="button">
    {post.imageUrl ? <Image source={{ uri: post.imageUrl }} style={styles.thumb} /> : <View style={[styles.thumb, styles.placeholder]}><Ionicons name="image-outline" size={28} color="#999" /></View>}
    <View style={{ flex: 1, marginLeft: 12, gap: 5 }}><Text style={[ui.heading, { fontSize: 16 }]} numberOfLines={2}>{post.item}</Text><View style={[ui.row, { gap: 6, flexWrap: 'wrap' }]}><Badge label={post.type} type={post.type} /><PostStatusBadge post={post} /></View><View style={[ui.row, { gap: 5 }]}><Ionicons name="location-outline" size={15} color={C.muted} /><Text style={[ui.muted, { flex: 1, fontSize: 13 }]} numberOfLines={1}>{post.location}</Text></View><View style={[ui.row, { gap: 5 }]}><Ionicons name="time-outline" size={15} color={C.muted} /><Text style={[ui.muted, { fontSize: 13 }]}>{new Date(post.created_at).toLocaleDateString()}</Text></View></View><Ionicons name="chevron-forward" size={19} color={C.text} />
  </TouchableOpacity>{children}</View>
}
const styles = StyleSheet.create({ thumb: { width: '38%', maxWidth: 138, aspectRatio: 1, borderRadius: 10, backgroundColor: '#efeee9' }, placeholder: { alignItems: 'center', justifyContent: 'center' } })
