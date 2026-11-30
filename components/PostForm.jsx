import { useState } from 'react'
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { C, ui } from './AppUI'
import MapPicker from './MapPicker'
import { uploadImage, removeImage } from '../lib/data'
import { supabase } from '../lib/supabase'
import { useUser } from '../hooks/useUser'
import { errorMessage } from '../lib/errors'

export default function PostForm({ initial = null }) {
  const { width } = useWindowDimensions(); const compact = width < 350
  const router = useRouter(); const insets = useSafeAreaInsets(); const { user, notifyPostsChanged } = useUser()
  const [type, setType] = useState(initial?.type || 'lost'); const [item, setItem] = useState(initial?.item || ''); const [location, setLocation] = useState(initial?.location || ''); const [description, setDescription] = useState(initial?.description || ''); const [contact, setContact] = useState(initial?.contact || ''); const [messenger, setMessenger] = useState(initial?.messenger || '')
  const [point, setPoint] = useState(initial?.latitude != null ? { latitude: initial.latitude, longitude: initial.longitude } : null); const [mapOpen, setMapOpen] = useState(false); const [asset, setAsset] = useState(null); const [removePhoto, setRemovePhoto] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  async function pick() { setError(''); try { const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, quality: 0.7 }); if (!r.canceled && r.assets?.[0]) { setAsset(r.assets[0]); setRemovePhoto(false) } } catch (err) { setError('Could not open your photos. Check photo permissions and try again.') } }
  async function save() {
    setError(''); if (![item, location, description, contact, messenger].every(x => x.trim())) return setError('Please fill in all required fields.')
    setBusy(true); let uploaded = null
    try {
      if (asset) uploaded = await uploadImage('post-images', user.id, asset)
      const payload = { type, item: item.trim(), location: location.trim(), description: description.trim(), contact: contact.trim(), messenger: messenger.trim(), latitude: point?.latitude ?? null, longitude: point?.longitude ?? null, image_path: uploaded || (removePhoto ? null : initial?.image_path || null) }
      const request = initial ? supabase.from('posts').update(payload).eq('id', initial.id) : supabase.from('posts').insert(payload)
      const { error: err } = await request.select('id').single(); if (err) throw err
      const oldPath = initial?.image_path; uploaded = null
      if (oldPath && (asset || removePhoto)) await removeImage('post-images', oldPath)
      setItem(''); setLocation(''); setDescription(''); setContact(''); setMessenger(''); setPoint(null); setAsset(null); setRemovePhoto(false); setType('lost'); notifyPostsChanged(); router.replace('/(dashboard)/feed')
    } catch (err) { if (uploaded) console.warn('Post image may need cleanup after an uncertain save.'); setError(errorMessage(err, err?.message?.startsWith('Please choose') || err?.message?.startsWith('The selected image') ? err.message : 'Could not save your post. Please try again.')) } finally { setBusy(false) }
  }
  return <KeyboardAvoidingView style={ui.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.content, { paddingTop: insets.top + 14 }]}><View style={[ui.row, { marginBottom: 18, justifyContent: 'space-between' }]}><TouchableOpacity onPress={() => initial && router.canGoBack() ? router.back() : router.navigate('/(dashboard)/feed')} accessibilityRole="button" accessibilityLabel="Back" hitSlop={10}><Ionicons name="arrow-back" size={22} color={C.text} /></TouchableOpacity><Text style={[ui.heading, { fontSize: 19 }]}>{initial ? 'Edit post' : 'Create post'}</Text><View style={{ width: 22 }} /></View>
    <View style={[ui.row, { gap: 8 }]}>{['lost', 'found'].map(v => <TouchableOpacity key={v} accessibilityRole="radio" accessibilityState={{ checked: type === v }} style={{ flex: 1, minHeight: 44, flexDirection: 'row', gap: 9, justifyContent: 'center', alignItems: 'center', borderRadius: 11, backgroundColor: v === 'lost' ? C.orange : C.sage }} onPress={() => setType(v)}><Ionicons name={type === v ? 'radio-button-on' : 'radio-button-off'} size={19} color={v === 'lost' ? '#d86c1b' : C.green} /><Text style={{ fontWeight: '700', color: v === 'lost' ? '#853006' : C.text, textTransform: 'capitalize' }}>{v}</Text></TouchableOpacity>)}</View>
    <TouchableOpacity onPress={pick} style={{ marginTop: 16, minHeight: 76, flexDirection: 'row', gap: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: '#b8bbb2', borderRadius: 12 }}>
      {asset || (initial?.imageUrl && !removePhoto) ? <Image source={{ uri: asset?.uri || initial.imageUrl }} style={{ width: 62, height: 56, borderRadius: 8 }} /> : <Ionicons name="image-outline" size={28} color={C.text} />}
      <View><Text style={{ fontWeight: '700', color: C.text }}>{asset || (initial?.imageUrl && !removePhoto) ? 'Change photo' : 'Add photo'}</Text><Text style={[ui.muted, { fontSize: 12, marginTop: 3 }]}>JPEG, PNG or WebP, up to 10 MB</Text></View>
    </TouchableOpacity>
    {(asset || (initial?.imageUrl && !removePhoto)) && <Text onPress={() => { setAsset(null); setRemovePhoto(true) }} style={{ color: '#9b3429', marginTop: 8 }}>Remove photo</Text>}
    <Text style={ui.label}>Item *</Text><TextInput style={ui.input} value={item} onChangeText={setItem} maxLength={160} placeholder="e.g., Wallet, ID, umbrella" />
    <Text style={ui.label}>Location *</Text><View style={{ flexDirection: compact ? 'column' : 'row', gap: 8 }}><TextInput style={[ui.input, { flex: compact ? undefined : 1 }]} value={location} onChangeText={setLocation} maxLength={200} placeholder="e.g., Main Building, Library" /><TouchableOpacity onPress={() => setMapOpen(true)} style={[ui.outline, { flexDirection: 'row', gap: 6, backgroundColor: C.sage, borderColor: C.sage }]}><Ionicons name="map-outline" size={18} color={C.green} /><Text style={{ color: C.green, fontWeight: '600', fontSize: 13 }}>{point ? 'Change pin' : 'Choose on map'}</Text></TouchableOpacity></View>{point && <Text onPress={() => setPoint(null)} style={{ color: '#9b3429', marginTop: 6 }}>Remove map pin</Text>}
    <Text style={ui.label}>Description *</Text><TextInput style={[ui.input, { minHeight: 65, textAlignVertical: 'top' }]} multiline value={description} onChangeText={setDescription} maxLength={4000} placeholder="Brief details" />
    <Text style={ui.label}>Contact number *</Text><TextInput style={ui.input} value={contact} onChangeText={setContact} maxLength={120} keyboardType="phone-pad" placeholder="Contact number" />
    <Text style={ui.label}>Messenger *</Text><TextInput style={ui.input} value={messenger} onChangeText={setMessenger} maxLength={200} placeholder="Messenger name" />
    {!!error && <Text style={ui.error}>{error}</Text>}<TouchableOpacity disabled={busy} onPress={save} style={[ui.button, { marginTop: 18 }]}>{busy ? <ActivityIndicator color="white" /> : <Text style={ui.buttonText}>{initial ? 'Save changes' : 'Post item'}</Text>}</TouchableOpacity>
    <MapPicker key={`${point?.latitude ?? 'new'}-${point?.longitude ?? 'new'}-${mapOpen}`} visible={mapOpen} value={point} onClose={() => setMapOpen(false)} onSelect={setPoint} />
  </ScrollView></KeyboardAvoidingView>
}
