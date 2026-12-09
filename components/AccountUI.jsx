import { useEffect, useState } from 'react'
import { Image, Text, TouchableOpacity, View } from 'react-native'
import { Image as CachedImage } from 'expo-image'
import { Ionicons } from '@expo/vector-icons'
import { C, ui } from './AppUI'

export function PageHeader({ title, onBack, showBrand = false, right = null }) {
  return <>{showBrand && <View style={[ui.row, { paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: '#cbd9b8', marginBottom: 18 }]}><Image source={require('../assets/img/logo.png')} accessibilityLabel="Found IT logo" resizeMode="contain" style={{ width: 42, height: 42, borderRadius: 8 }} /><View style={{ marginLeft: 7 }}><Text style={{ color: C.green, fontSize: 21, fontWeight: '800' }}>Found IT!</Text><Text style={{ color: C.text, fontSize: 11 }}>CvSU Lost and Found App</Text></View></View>}<View style={[ui.row, { gap: 8, marginBottom: 18, paddingTop: showBrand ? 0 : 14 }]}>{onBack && <TouchableOpacity onPress={onBack} accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} style={{ width: 44, height: 48, marginLeft: -10, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity>}<Text accessibilityRole="header" style={[ui.title, { flex: 1, flexShrink: 1 }]}>{title}</Text>{right}</View></>
}
export function Avatar({ uri, size = 104, cacheKey, onImageError }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [uri])
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>{uri && !failed ? <CachedImage source={cacheKey ? { uri, cacheKey } : { uri }} cachePolicy="memory" onError={() => { setFailed(true); onImageError?.() }} style={{ width: '100%', height: '100%' }} /> : <Ionicons name="person" size={size * 0.5} color={C.green} />}</View>
}
export function MenuRow({ icon, title, subtitle, onPress, last = false, destructive = false }) {
  return <TouchableOpacity accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={[ui.row, { minHeight: 58, gap: 14, paddingHorizontal: 14, borderBottomWidth: last ? 0 : 1, borderBottomColor: C.line }]}><Ionicons name={icon} size={23} color={destructive ? '#aa302b' : C.text} /><View style={{ flex: 1, paddingVertical: 10 }}><Text style={{ color: destructive ? '#aa302b' : C.text, fontSize: 15, fontWeight: '600' }}>{title}</Text>{!!subtitle && <Text style={[ui.muted, { marginTop: 2 }]} numberOfLines={2}>{subtitle}</Text>}</View>{onPress && <Ionicons name="chevron-forward" size={20} color={C.muted} />}</TouchableOpacity>
}
export const menuGroup = { borderWidth: 1, borderColor: C.line, borderRadius: 10, overflow: 'hidden', marginBottom: 16 }
