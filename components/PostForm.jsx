import { footerBottomPadding } from '../lib/safeArea'
import { useRef, useState } from 'react'
import { Image, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { C, ui } from './AppUI'
import { MotionChoice, MotionPressable } from './MotionUI'
import MapPicker from './MapPicker'
import PhotoPreview from './PhotoPreview'
import { uploadImage, removeImage } from '../lib/data'
import { supabase } from '../lib/supabase'
import { useUser } from '../hooks/useUser'
import { errorMessage } from '../lib/errors'
import { useToast } from './Toast'
import { useTabletLayout } from '../lib/tabletLayout'

const MAX_PHOTOS = 5
export default function PostForm({ initial = null }) {
  const { width, height, fontScale } = useWindowDimensions()
  // Tablets: header and footer line up with a wider form; landscape splits it
  // into two columns. Phones keep the original layout.
  const L = useTabletLayout({ maxWidth: width >= 1000 && width > height ? 1180 : 868 })
  const column = L.wide ? { flex: 1, minWidth: 0 } : null
  const router = useRouter(); const insets = useSafeAreaInsets(); const { user, notifyPostsChanged } = useUser(); const toast = useToast()
  const [type, setType] = useState(initial?.type || 'lost'); const [item, setItem] = useState(initial?.item || ''); const [location, setLocation] = useState(initial?.location || ''); const [description, setDescription] = useState(initial?.description || ''); const [contact, setContact] = useState(initial?.contact || ''); const [messenger, setMessenger] = useState(initial?.messenger || '')
  const [point, setPoint] = useState(initial?.latitude != null ? { latitude: initial.latitude, longitude: initial.longitude } : null)
  const initialPaths = initial?.imagePaths || (initial?.image_path ? [initial.image_path] : [])
  const [photos, setPhotos] = useState(() => initialPaths.map((path, index) => ({ path, uri: initial?.imageUrls?.[index] || (index === 0 ? initial?.imageUrl : null) })))
  const [mapOpen, setMapOpen] = useState(false); const [previewIndex, setPreviewIndex] = useState(null); const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const [photoStripWidth, setPhotoStripWidth] = useState(0)
  const picking = useRef(false)
  const photoSize = Math.max(1, (photoStripWidth - 20) / 3)
  const emptySlots = Math.max(0, 3 - photos.length - (photos.length < MAX_PHOTOS ? 1 : 0))
  const fail = message => { setError(message); toast(message, 'error') }
  const goBack = () => initial && router.canGoBack() ? router.back() : router.navigate('/(dashboard)/feed')
  async function pick() {
    if (picking.current || photos.length >= MAX_PHOTOS) return
    picking.current = true
    setError('')
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: MAX_PHOTOS - photos.length, quality: 0.7 })
      if (result.canceled || !result.assets?.length) return
      if (result.assets.length > MAX_PHOTOS - photos.length) return fail('You can add up to 5 photos.')
      if (result.assets.some(asset => asset.mimeType && !['image/jpeg', 'image/png', 'image/webp'].includes(asset.mimeType))) return fail('Please choose JPEG, PNG or WebP images.')
      if (result.assets.some(asset => asset.fileSize > 10 * 1024 * 1024)) return fail('Each photo must be 10 MB or less.')
      setPhotos(previous => [...previous, ...result.assets.map(asset => ({ uri: asset.uri, asset }))])
    } catch { fail('Could not open your photos. Check photo permissions and try again.') }
    finally { picking.current = false }
  }
  async function save() {
    setError('')
    if (![item, location, description, contact, messenger].every(value => value.trim())) return fail('Please fill in all required fields.')
    setBusy(true); const uploaded = []; let writeStarted = false
    try {
      const paths = []
      for (const photo of photos) {
        if (photo.path) paths.push(photo.path)
        else { const path = await uploadImage('post-images', user.id, photo.asset); uploaded.push(path); paths.push(path) }
      }
      const payload = { type, item: item.trim(), location: location.trim(), description: description.trim(), contact: contact.trim(), messenger: messenger.trim(), latitude: point?.latitude ?? null, longitude: point?.longitude ?? null, image_paths: paths, image_path: paths[0] || null }
      const request = initial ? supabase.from('posts').update(payload).eq('id', initial.id) : supabase.from('posts').insert(payload)
      writeStarted = true
      const { error: err } = await request.select('id').single(); if (err) throw err
      await Promise.all(initialPaths.filter(path => !paths.includes(path)).map(path => removeImage('post-images', path)))
      setItem(''); setLocation(''); setDescription(''); setContact(''); setMessenger(''); setPoint(null); setPhotos([]); setType('lost'); notifyPostsChanged(); router.replace('/(dashboard)/feed'); toast(initial ? 'Post updated.' : 'Post published.')
    } catch (err) {
      if (!writeStarted) await Promise.all(uploaded.map(path => removeImage('post-images', path)))
      else if (uploaded.length) console.warn('Post photos may need cleanup after an uncertain save.')
      const message = errorMessage(err, err?.message?.startsWith('Please choose') || err?.message?.startsWith('The selected image') || err?.message?.startsWith('Could not prepare') ? err.message : 'Could not save your post. Please try again.')
      setError(message); toast(message, 'error')
    } finally { setBusy(false) }
  }
  const stackChoices = width < 320 || fontScale > 1.45
  return <KeyboardAvoidingView style={ui.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={[ui.row, { paddingTop: 10, paddingHorizontal: 16, paddingBottom: 14, gap: 14 }, L.tablet && { width: '100%', maxWidth: L.contentWidth + L.sidePadding * 2, alignSelf: 'center', paddingHorizontal: L.sidePadding }]}><TouchableOpacity onPress={goBack} accessibilityRole="button" accessibilityLabel="Back" hitSlop={10}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text style={[ui.heading, { fontSize: 19 }]}>{initial ? 'Edit post' : 'Create post'}</Text></View>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.content, { paddingBottom: 20 }, L.contentStyle]}>
      <View style={L.wide ? { flexDirection: 'row', gap: 28, alignItems: 'flex-start' } : null}><View style={column}>
      <Text style={[ui.heading, { fontSize: 17, marginBottom: 10 }]}>What are you reporting?</Text>
      <View style={{ flexDirection: stackChoices ? 'column' : 'row', gap: 10 }}>{['lost', 'found'].map(value => <MotionChoice key={value} selected={type === value} activeColor={C.sage} inactiveColor={C.card} accessibilityRole="radio" accessibilityState={{ checked: type === value }} onPress={() => setType(value)} style={{ minHeight: 92, borderWidth: 1, borderColor: type === value ? C.green : C.line, borderRadius: 12, padding: 12, justifyContent: 'center' }}><View style={[ui.row, { gap: 8 }]}><Ionicons name={value === 'lost' ? 'search-outline' : 'cube-outline'} size={22} color={C.green} /><Text style={{ fontSize: 16, fontWeight: '700', color: C.text, flex: 1 }}>{value === 'lost' ? 'Lost' : 'Found'}</Text><Ionicons name={type === value ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={type === value ? C.green : C.muted} /></View><Text style={[ui.muted, { marginTop: 6, lineHeight: 18 }]}>{value === 'lost' ? 'I lost an item' : 'I found an item'}</Text></MotionChoice>)}</View>
      <Text style={[ui.heading, { fontSize: 17, marginTop: 20, marginBottom: 10 }]}>Photos ({photos.length} of {MAX_PHOTOS})</Text>
      <View onLayout={event => setPhotoStripWidth(event.nativeEvent.layout.width)}>
        {photoStripWidth > 0 && <ScrollView horizontal showsHorizontalScrollIndicator keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 8 }}>
          {photos.map((photo, index) => <View key={photo.path || `${photo.uri}-${index}`} style={{ width: photoSize, height: photoSize }}><TouchableOpacity onPress={() => setPreviewIndex(index)} accessibilityRole="button" accessibilityLabel={`Preview photo ${index + 1}`} style={{ flex: 1, borderRadius: 12, overflow: 'hidden', backgroundColor: C.line }}>{photo.uri ? <Image source={{ uri: photo.uri }} style={{ width: '100%', height: '100%' }} /> : <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}><Ionicons name="image-outline" color={C.muted} size={26} /></View>}</TouchableOpacity><TouchableOpacity onPress={() => setPhotos(previous => previous.filter((_, i) => i !== index))} accessibilityRole="button" accessibilityLabel={`Remove photo ${index + 1}`} hitSlop={6} style={{ position: 'absolute', right: 4, top: 4, width: 32, height: 32, borderRadius: 16, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="close" size={20} color={C.text} /></TouchableOpacity></View>)}
          {photos.length < MAX_PHOTOS && <TouchableOpacity onPress={pick} accessibilityRole="button" accessibilityLabel="Add photos" style={{ width: photoSize, height: photoSize, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: C.green, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center', gap: 4 }}><Ionicons name="add" size={28} color={C.green} /><Text style={{ color: C.green, fontWeight: '600', textAlign: 'center' }}>Add photo</Text></TouchableOpacity>}
          {Array.from({ length: emptySlots }, (_, index) => <View key={`empty-${index}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: photoSize, height: photoSize, borderRadius: 12, backgroundColor: '#e9e9e6', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="image-outline" size={26} color="#a6aaa5" /></View>)}
        </ScrollView>}
      </View>
      <Text style={[ui.muted, { fontSize: 12, lineHeight: 18 }]}>JPEG, PNG or WebP, up to 10 MB each. Tap to preview.{photos.length >= 3 ? ' Swipe to see more.' : ''}</Text>
      </View><View style={column}>
      <Text style={ui.label}>Item <Text style={{ color: '#b42318' }}>*</Text></Text><TextInput style={ui.input} value={item} onChangeText={setItem} maxLength={160} placeholder="e.g., Wallet, ID, umbrella" />
      <Text style={ui.label}>Description <Text style={{ color: '#b42318' }}>*</Text></Text><TextInput style={[ui.input, { minHeight: 80, textAlignVertical: 'top' }]} multiline value={description} onChangeText={setDescription} maxLength={4000} placeholder="Brief details" />
      <Text style={ui.label}>Location <Text style={{ color: '#b42318' }}>*</Text></Text><View style={[ui.row, { gap: 8 }]}><TextInput style={[ui.input, { flex: 1, minWidth: 0 }]} value={location} onChangeText={setLocation} maxLength={200} placeholder="e.g., Main Building" /><TouchableOpacity onPress={() => setMapOpen(true)} accessibilityRole="button" accessibilityLabel={point ? 'Change map pin' : 'Choose location on map'} style={[ui.outline, { width: 48, minHeight: 48, paddingHorizontal: 0, backgroundColor: C.sage, borderColor: C.sage }]}><Ionicons name="map-outline" size={22} color={C.green} /></TouchableOpacity></View>
      {point ? <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', marginTop: 8, backgroundColor: C.sage, borderRadius: 10, paddingLeft: 10 }}><Ionicons name="location" size={16} color={C.green} /><Text style={{ color: C.green, fontWeight: '600', marginLeft: 6 }}>Map pin added</Text><TouchableOpacity onPress={() => setPoint(null)} accessibilityRole="button" accessibilityLabel="Remove map pin" hitSlop={6} style={{ padding: 10 }}><Ionicons name="close" size={18} color={C.green} /></TouchableOpacity></View> : <Text style={[ui.muted, { fontSize: 12, marginTop: 6 }]}>Map pin is optional.</Text>}
      <Text style={ui.label}>Contact number <Text style={{ color: '#b42318' }}>*</Text></Text><TextInput style={ui.input} value={contact} onChangeText={setContact} maxLength={120} keyboardType="phone-pad" placeholder="Contact number" />
      <Text style={ui.label}>Messenger <Text style={{ color: '#b42318' }}>*</Text></Text><TextInput style={ui.input} value={messenger} onChangeText={setMessenger} maxLength={200} placeholder="Messenger name" />
      </View></View>
    </ScrollView>
    <View style={{ borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg, paddingHorizontal: 16, paddingTop: 10, paddingBottom: footerBottomPadding(insets.bottom) }}><View style={{ width: '100%', maxWidth: L.tablet ? L.contentWidth : 620, alignSelf: 'center', gap: 8 }}>{!!error && <Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>}<View style={[{ gap: 8 }, L.wide && { flexDirection: 'row-reverse' }]}><MotionPressable disabled={busy} onPress={save} style={[ui.button, L.wide && { flex: 2 }]} accessibilityRole="button"><Text style={ui.buttonText}>{busy ? 'Saving...' : initial ? 'Save changes' : 'Post item'}</Text></MotionPressable><TouchableOpacity disabled={busy} onPress={goBack} accessibilityRole="button" style={[ui.outline, L.wide && { flex: 1 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Back</Text></TouchableOpacity></View></View></View>
    <MapPicker key={`${point?.latitude ?? 'new'}-${point?.longitude ?? 'new'}-${mapOpen}`} visible={mapOpen} value={point} onClose={() => setMapOpen(false)} onSelect={setPoint} />
    <PhotoPreview photos={photos.map(photo => photo.uri)} index={previewIndex} onClose={() => setPreviewIndex(null)} />
  </KeyboardAvoidingView>
}
