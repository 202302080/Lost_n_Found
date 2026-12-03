import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'

export const C = { bg: '#f9f6f1', card: '#fcfaf7', group: '#f0f0eb', green: '#205733', text: '#191d1c', muted: '#656963', line: '#d6d6d2', orange: '#ffdfc7', sage: '#e5ecd9' }
export const ui = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg }, content: { width: '100%', maxWidth: 620, alignSelf: 'center', paddingHorizontal: 16, paddingBottom: 24 },
  title: { fontSize: 25, fontWeight: '700', color: C.text }, heading: { fontSize: 20, fontWeight: '700', color: C.text }, muted: { color: C.muted, fontSize: 14 },
  input: { borderColor: C.line, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, minHeight: 48, paddingVertical: 9, color: C.text, backgroundColor: C.card, fontSize: 15 },
  label: { color: C.text, fontWeight: '700', marginBottom: 6, marginTop: 10 }, button: { minHeight: 48, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: C.green, paddingHorizontal: 16 },
  buttonText: { color: 'white', fontWeight: '700', fontSize: 15 }, outline: { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  card: { backgroundColor: C.card, borderRadius: 14, padding: 10, borderWidth: 1, borderColor: '#e9e5df', marginBottom: 12 }, row: { flexDirection: 'row', alignItems: 'center' },
  error: { color: '#a63429', fontSize: 14, marginVertical: 8 },
})
export function Badge({ label, type }) {
  const bg = type === 'lost' ? C.orange : type === 'returned' ? '#ececea' : C.sage
  return <View style={{ backgroundColor: bg, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 7, alignSelf: 'flex-start' }}><Text style={{ fontSize: 11, fontWeight: '700', color: type === 'lost' ? '#8b390d' : '#245532' }}>{label.toUpperCase()}</Text></View>
}
export function PostRow({ post, onPress, children, cardStyle }) {
  return <View style={[ui.card, cardStyle]}><TouchableOpacity style={[ui.row, { alignItems: 'center' }]} onPress={onPress} accessibilityRole="button">
    {post.imageUrl ? <Image source={{ uri: post.imageUrl }} style={styles.thumb} /> : <View style={[styles.thumb, styles.placeholder]}><Ionicons name="image-outline" size={28} color="#999" /></View>}
    <View style={{ flex: 1, marginLeft: 12, gap: 5 }}><Text style={[ui.heading, { fontSize: 16 }]} numberOfLines={2}>{post.item}</Text><View style={[ui.row, { gap: 6, flexWrap: 'wrap' }]}><Badge label={post.type} type={post.type} /><Badge label={post.status || 'active'} type={post.status} /></View><View style={[ui.row, { gap: 5 }]}><Ionicons name="location-outline" size={15} color={C.muted} /><Text style={[ui.muted, { flex: 1, fontSize: 13 }]} numberOfLines={1}>{post.location}</Text></View><View style={[ui.row, { gap: 5 }]}><Ionicons name="time-outline" size={15} color={C.muted} /><Text style={[ui.muted, { fontSize: 13 }]}>{new Date(post.created_at).toLocaleDateString()}</Text></View></View><Ionicons name="chevron-forward" size={19} color={C.text} />
  </TouchableOpacity>{children}</View>
}
const styles = StyleSheet.create({ thumb: { width: '38%', maxWidth: 138, aspectRatio: 1, borderRadius: 10, backgroundColor: '#efeee9' }, placeholder: { alignItems: 'center', justifyContent: 'center' } })
