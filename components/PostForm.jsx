import { footerBottomPadding } from '../lib/safeArea'
import { useCallback, useRef, useState } from 'react'
import { ActionSheetIOS, Alert, Image, Platform, ScrollView, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { KeyboardAvoidingView, KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { useKeyboardOcclusion } from '../hooks/useKeyboardOcclusion'
import * as ImagePicker from 'expo-image-picker'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { C, ui } from './AppUI'
import { MotionChoice, MotionPressable } from './MotionUI'
import MapPicker from './MapPicker'
import PhotoPreview from './PhotoPreview'
import { uploadImage, removeImage } from '../lib/data'
import { supabase } from '../lib/supabase'
import { useUser } from '../hooks/useUser'
import { errorMessage } from '../lib/errors'
import { formatCoordinates, useCampusPlace } from '../lib/campusPlace'
import { useToast } from './Toast'
import { useTabletLayout } from '../lib/tabletLayout'
import { usePostActions } from '../contexts/PostActionsContext'

const MAX_PHOTOS = 5
export default function PostForm({ initial = null, initialType = 'lost', showBack = false, backHref = '/(dashboard)/feed', doneHref = '/(dashboard)/feed' }) {
  const { width, height, fontScale } = useWindowDimensions()
  const { keyboardOpen } = useKeyboardOcclusion()
  const [footerHeight, setFooterHeight] = useState(0)
  // Tablets: header and footer line up with a wider form; landscape splits it
  // into two columns. Phones keep the original layout.
  const L = useTabletLayout({ maxWidth: width >= 1000 && width > height ? 1180 : 868 })
  const column = L.wide ? { flex: 1, minWidth: 0 } : null
  const router = useRouter(); const insets = useSafeAreaInsets(); const { user, notifyPostsChanged } = useUser(); const toast = useToast()
  const [type, setType] = useState(initial?.type || initialType); const [item, setItem] = useState(initial?.item || ''); const [detail, setDetail] = useState(initial?.location_detail || ''); const [description, setDescription] = useState(initial?.description || '')
  const [point, setPoint] = useState(initial?.latitude != null ? { latitude: initial.latitude, longitude: initial.longitude } : null)
  // The location name is set by the server from the pin, so it always matches it.
  const place = useCampusPlace(point)
  const initialPaths = initial?.imagePaths || (initial?.image_path ? [initial.image_path] : [])
  const [photos, setPhotos] = useState(() => initialPaths.map((path, index) => ({ path, uri: initial?.imageUrls?.[index] || (index === 0 ? initial?.imageUrl : null) })))
  const [mapOpen, setMapOpen] = useState(false); const [previewIndex, setPreviewIndex] = useState(null); const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const [photoStripWidth, setPhotoStripWidth] = useState(0)
  const [photoSourceOpen, setPhotoSourceOpen] = useState(false)
  const { setPostActionsVisible } = usePostActions()
  const picking = useRef(false)
  const photoSize = Math.max(1, (photoStripWidth - 20) / 3)
  const emptySlots = Math.max(0, 3 - photos.length - (photos.length < MAX_PHOTOS ? 1 : 0))
  const fail = message => { setError(message); toast(message, 'error') }
  const goBack = () => (initial || showBack) && router.canGoBack() ? router.back() : router.navigate(backHref)
  const hasChanges = type !== (initial?.type || initialType) || item !== (initial?.item || '') || detail !== (initial?.location_detail || '') || description !== (initial?.description || '') || (point?.latitude ?? null) !== (initial?.latitude ?? null) || (point?.longitude ?? null) !== (initial?.longitude ?? null) || photos.length !== initialPaths.length || photos.some((photo, index) => photo.path !== initialPaths[index])
  useFocusEffect(useCallback(() => {
    if (initial) return
    setPostActionsVisible(hasChanges || busy)
    return () => setPostActionsVisible(false)
  }, [initial, hasChanges, busy, setPostActionsVisible]))
  function cancel() {
    if (busy) return
    setType(initial?.type || initialType); setItem(initial?.item || ''); setDetail(initial?.location_detail || ''); setDescription(initial?.description || '')
    setPoint(initial?.latitude != null ? { latitude: initial.latitude, longitude: initial.longitude } : null)
    setPhotos(initialPaths.map((path, index) => ({ path, uri: initial?.imageUrls?.[index] || (index === 0 ? initial?.imageUrl : null) })))
    setError(''); setPhotoSourceOpen(false); goBack()
  }
  function choosePhotoSource() {
    if (picking.current || photos.length >= MAX_PHOTOS) return
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ options: ['Cancel', 'Take photo', 'Choose from gallery'], cancelButtonIndex: 0 }, index => {
        if (index === 1) pick('camera')
        if (index === 2) pick('gallery')
      })
    } else if (Platform.OS === 'android') {
      Alert.alert('Add photo', 'Choose a photo source', [
        { text: 'Camera', onPress: () => pick('camera') },
        { text: 'Gallery', onPress: () => pick('gallery') },
        { text: 'Cancel', style: 'cancel' },
      ])
    } else {
      setPhotoSourceOpen(open => !open)
    }
  }
  async function pick(source) {
    if (picking.current || photos.length >= MAX_PHOTOS) return
    picking.current = true
    setPhotoSourceOpen(false)
    setError('')
    try {
      if (source === 'camera' && Platform.OS !== 'web') {
        const permission = await ImagePicker.requestCameraPermissionsAsync()
        if (!permission.granted) return fail('Camera access is needed to take a photo. Please allow it in your device settings.')
      }
      const result = source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: MAX_PHOTOS - photos.length, quality: 0.7 })
      if (result.canceled || !result.assets?.length) return
      if (result.assets.length > MAX_PHOTOS - photos.length) return fail('You can add up to 5 photos.')
      if (result.assets.some(asset => asset.mimeType && !['image/jpeg', 'image/png', 'image/webp'].includes(asset.mimeType))) return fail('Please choose JPEG, PNG or WebP images.')
      if (result.assets.some(asset => asset.fileSize > 10 * 1024 * 1024)) return fail('Each photo must be 10 MB or less.')
      setPhotos(previous => [...previous, ...result.assets.map(asset => ({ uri: asset.uri, asset }))])
    } catch { fail(source === 'camera' ? 'Could not open your camera. Check camera access and try again.' : 'Could not open your photos. Check photo permissions and try again.') }
    finally { picking.current = false }
  }
  async function save() {
    setError('')
    if (![item, description].every(value => value.trim())) return fail('Please fill in all required fields.')
    if (!point) return fail(`Pin where the item was ${type === 'found' ? 'found' : 'lost'} on the campus map.`)
    setBusy(true); const uploaded = []; let writeStarted = false
    try {
      let profileContact = null
      if (!initial) {
        const { data, error: contactError } = await supabase.rpc('get_my_profile_contact').maybeSingle()
        if (contactError) throw contactError
        if (!data) return fail('Add your contact details in your profile before creating a post.')
        profileContact = data
      }
      const paths = []
      for (const photo of photos) {
        if (photo.path) paths.push(photo.path)
        else { const path = await uploadImage('post-images', user.id, photo.asset); uploaded.push(path); paths.push(path) }
      }
      const payload = { type, item: item.trim(), location: place.name || 'CvSU Indang campus', location_detail: detail.trim() || null, description: description.trim(), ...(profileContact || {}), latitude: point?.latitude ?? null, longitude: point?.longitude ?? null, image_paths: paths, image_path: paths[0] || null }
      const request = initial ? supabase.from('posts').update(payload).eq('id', initial.id) : supabase.from('posts').insert(payload)
      writeStarted = true
      const { error: err } = await request.select('id').single(); if (err) throw err
      await Promise.all(initialPaths.filter(path => !paths.includes(path)).map(path => removeImage('post-images', path)))
      setItem(''); setDetail(''); setDescription(''); setPoint(null); setPhotos([]); setType('lost'); notifyPostsChanged(); router.replace(doneHref); toast(initial ? 'Post updated.' : 'Post published.')
    } catch (err) {
      if (!writeStarted) await Promise.all(uploaded.map(path => removeImage('post-images', path)))
      else if (uploaded.length) console.warn('Post photos may need cleanup after an uncertain save.')
      const message = errorMessage(err, err?.message?.startsWith('Please choose') || err?.message?.startsWith('The selected image') || err?.message?.startsWith('Could not prepare') ? err.message : 'Could not save your post. Please try again.')
      setError(message); toast(message, 'error')
    } finally { setBusy(false) }
  }
  const stackChoices = width < 320 || fontScale > 1.45
  return <KeyboardAvoidingView style={ui.page} behavior="padding" automaticOffset>
    <View style={[{ paddingTop: initial ? 10 : 8, paddingHorizontal: 16, paddingBottom: initial ? 14 : 8 }, L.tablet && { width: '100%', maxWidth: L.contentWidth + L.sidePadding * 2, alignSelf: 'center', paddingHorizontal: L.sidePadding }]}><View style={initial ? [ui.row, { gap: 14 }] : ui.tabHeader}>{(initial || showBack) && <TouchableOpacity onPress={goBack} accessibilityRole="button" accessibilityLabel="Back" hitSlop={12} style={{ minWidth: 44, minHeight: 48, justifyContent: 'center' }}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity>}<Text accessibilityRole="header" style={initial ? [ui.heading, { fontSize: 19 }] : ui.title}>{initial ? 'Edit post' : 'Create post'}</Text></View></View>
    <KeyboardAwareScrollView bottomOffset={(hasChanges || busy ? footerHeight : 0) + 16} keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.content, { paddingBottom: 24 }, L.contentStyle]}>
      {!initial && <Text style={[ui.muted, { lineHeight: 20, marginBottom: 20 }]}>Share a few details to help an item find its way home.</Text>}
      <View style={L.wide ? { flexDirection: 'row', gap: 28, alignItems: 'flex-start' } : null}><View style={column}>
      <Text accessibilityRole="header" style={[ui.heading, { fontSize: 17, marginBottom: 10 }]}>{initial ? 'What are you reporting?' : 'What happened?'}</Text>
      <View style={{ flexDirection: stackChoices ? 'column' : 'row', gap: 10 }}>{['lost', 'found'].map(value => <MotionChoice key={value} selected={type === value} activeColor={C.sage} inactiveColor={C.card} accessibilityRole="radio" accessibilityState={{ checked: type === value }} onPress={() => setType(value)} style={{ minHeight: 88, borderWidth: 1, borderColor: type === value ? C.green : '#e9e5df', borderRadius: 12, padding: 14, justifyContent: 'center' }}><View style={[ui.row, { gap: 8 }]}><Ionicons name={value === 'lost' ? 'search-outline' : 'cube-outline'} size={22} color={C.green} /><Text style={{ fontSize: 16, fontWeight: '700', color: C.text, flex: 1 }}>{value === 'lost' ? 'Lost' : 'Found'}</Text><Ionicons name={type === value ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={type === value ? C.green : C.muted} /></View><Text style={[ui.muted, { marginTop: 6, lineHeight: 18 }]}>{value === 'lost' ? 'I lost an item' : 'I found an item'}</Text></MotionChoice>)}</View>
      <View style={[ui.row, { justifyContent: 'space-between', marginTop: 24, marginBottom: 5 }]}><Text accessibilityRole="header" style={[ui.heading, { fontSize: 17 }]}>Photos</Text><Text style={[ui.muted, { fontSize: 13 }]}>{photos.length} / {MAX_PHOTOS}</Text></View>
      <Text style={[ui.muted, { fontSize: 13, lineHeight: 19, marginBottom: 12 }]}>Add photos to help others recognize the item. Avoid showing ID numbers or other sensitive details.</Text>
      <View onLayout={event => setPhotoStripWidth(event.nativeEvent.layout.width)}>
        {photoStripWidth > 0 && <ScrollView horizontal showsHorizontalScrollIndicator keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 8 }}>
          {photos.map((photo, index) => <View key={photo.path || `${photo.uri}-${index}`} style={{ width: photoSize, height: photoSize }}><TouchableOpacity onPress={() => setPreviewIndex(index)} accessibilityRole="button" accessibilityLabel={`Preview photo ${index + 1}`} style={{ flex: 1, borderRadius: 12, overflow: 'hidden', backgroundColor: C.line }}>{photo.uri ? <Image source={{ uri: photo.uri }} style={{ width: '100%', height: '100%' }} /> : <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}><Ionicons name="image-outline" color={C.muted} size={26} /></View>}</TouchableOpacity><TouchableOpacity onPress={() => setPhotos(previous => previous.filter((_, i) => i !== index))} accessibilityRole="button" accessibilityLabel={`Remove photo ${index + 1}`} hitSlop={6} style={{ position: 'absolute', right: 4, top: 4, width: 32, height: 32, borderRadius: 16, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="close" size={20} color={C.text} /></TouchableOpacity></View>)}
          {photos.length < MAX_PHOTOS && <TouchableOpacity onPress={choosePhotoSource} accessibilityRole="button" accessibilityLabel="Add photos" accessibilityState={Platform.OS === 'web' ? { expanded: photoSourceOpen } : undefined} style={{ width: photoSize, height: photoSize, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: '#a6baa8', backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', gap: 4 }}><MaterialCommunityIcons name="camera-outline" size={26} color={C.green} /><Text style={{ color: C.green, fontWeight: '700', textAlign: 'center' }}>Add photo</Text></TouchableOpacity>}
          {Array.from({ length: emptySlots }, (_, index) => <View key={`empty-${index}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: photoSize, height: photoSize, borderRadius: 12, backgroundColor: '#e9e9e6', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="image-outline" size={26} color="#a6aaa5" /></View>)}
        </ScrollView>}
      </View>
      {photoSourceOpen && photos.length < MAX_PHOTOS && <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
        <TouchableOpacity onPress={() => pick('camera')} accessibilityRole="button" style={[ui.outline, { flex: 1 }]}><View style={[ui.row, { gap: 8 }]}><MaterialCommunityIcons name="camera-outline" size={20} color={C.green} /><Text style={{ color: C.green, fontWeight: '700' }}>Camera</Text></View></TouchableOpacity>
        <TouchableOpacity onPress={() => pick('gallery')} accessibilityRole="button" style={[ui.outline, { flex: 1 }]}><View style={[ui.row, { gap: 8 }]}><Ionicons name="images-outline" size={20} color={C.green} /><Text style={{ color: C.green, fontWeight: '700' }}>Gallery</Text></View></TouchableOpacity>
      </View>}
      <Text style={[ui.muted, { fontSize: 12, lineHeight: 18 }]}>JPEG, PNG or WebP, up to 10 MB each. Tap to preview.{photos.length >= 3 ? ' Swipe to see more.' : ''}</Text>
      </View><View style={column}>
      <View style={{ marginTop: L.wide ? 0 : 26, marginBottom: 4 }}><Text accessibilityRole="header" style={[ui.heading, { fontSize: 17 }]}>Item details</Text><Text style={[ui.muted, { fontSize: 13, lineHeight: 19, marginTop: 4 }]}>Fields marked * are required.</Text></View>
      <Text style={ui.label}>Item <Text style={{ color: '#b42318' }}>*</Text></Text><TextInput style={ui.input} value={item} onChangeText={setItem} accessibilityLabel="Item, required" maxLength={160} placeholder="e.g., Wallet, ID, umbrella" />
      <Text style={ui.label}>Description <Text style={{ color: '#b42318' }}>*</Text></Text><TextInput style={[ui.input, { minHeight: 80, textAlignVertical: 'top' }]} multiline accessibilityLabel="Description, required" value={description} onChangeText={setDescription} maxLength={4000} placeholder="Brief details" />
      <Text style={ui.label}>Location <Text style={{ color: '#b42318' }}>*</Text></Text>
      {point ? <View style={[ui.row, { gap: 12, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.card }]}>
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center' }}><MaterialCommunityIcons name="map-marker" size={22} color={C.green} /></View>
        <View style={{ flex: 1, minWidth: 0 }} accessible accessibilityLabel={`Pinned location: ${place.loading ? 'finding the place' : place.name || 'campus'}, ${formatCoordinates(point)}`}>
          <Text style={{ color: C.text, fontWeight: '700' }} numberOfLines={2}>{place.loading ? 'Finding the place…' : place.name || 'Pinned location'}</Text>
          <Text style={[ui.muted, { fontSize: 12, marginTop: 2 }]}>{formatCoordinates(point)}</Text>
        </View>
        <TouchableOpacity onPress={() => setMapOpen(true)} accessibilityRole="button" accessibilityLabel="Change pin" accessibilityHint="Opens the campus map to move the pin." style={[ui.outline, { minHeight: 44, paddingHorizontal: 14 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Change</Text></TouchableOpacity>
      </View> : <TouchableOpacity onPress={() => setMapOpen(true)} accessibilityRole="button" accessibilityLabel="Pin location on campus map, required" style={{ minHeight: 64, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: '#a6baa8', backgroundColor: C.sage, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14 }}>
        <MaterialCommunityIcons name="map-marker-plus-outline" size={22} color={C.green} /><Text style={{ color: C.green, fontWeight: '700' }}>Pin location on campus map</Text>
      </TouchableOpacity>}
      {!!place.error && <Text style={[ui.error, { marginTop: 6 }]}>{place.error}</Text>}
      <Text style={[ui.muted, { fontSize: 12, marginTop: 6, lineHeight: 17 }]}>{!point && initial?.location ? `Previously entered as “${initial.location}”. Pin it on the map to save changes; the name will then come from your pin.` : 'The location name is set from your pin and can’t be typed.'}</Text>
      <Text style={ui.label}>Location details <Text style={[ui.muted, { fontWeight: '400' }]}>(optional)</Text></Text>
      <TextInput style={ui.input} value={detail} onChangeText={value => setDetail(value.slice(0, 120))} accessibilityLabel="Location details, optional" maxLength={120} placeholder="e.g., 2nd floor, Room 204" />
      </View></View>
    </KeyboardAwareScrollView>
    {(hasChanges || busy) && <View onLayout={event => setFooterHeight(event.nativeEvent.layout.height)} style={{ borderTopWidth: 1, borderTopColor: '#e9e5df', backgroundColor: C.bg, paddingHorizontal: 16, paddingTop: 10, paddingBottom: keyboardOpen ? 10 : footerBottomPadding(insets.bottom) }}>
      <View style={{ width: '100%', maxWidth: L.tablet ? L.contentWidth : 620, alignSelf: 'center', gap: 8 }}>
        {error?.includes('contact details in your profile') && <TouchableOpacity accessibilityRole="button" onPress={() => router.push('/(dashboard)/edit-profile')} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: C.green, fontWeight: '700' }}>Add contact details</Text></TouchableOpacity>}
      {!!error && <Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>}
        <View style={{ flexDirection: stackChoices ? 'column-reverse' : 'row', gap: 8 }}>
          <TouchableOpacity disabled={busy} onPress={cancel} accessibilityRole="button" style={[ui.outline, { flex: stackChoices ? undefined : 1, flexDirection: 'row', gap: 8, opacity: busy ? 0.5 : 1 }]}><MaterialCommunityIcons name="close" size={20} color={C.green} /><Text style={{ color: C.green, fontWeight: '700' }}>Cancel</Text></TouchableOpacity>
          <MotionPressable disabled={busy} onPress={save} containerStyle={stackChoices ? null : { flex: 2 }} style={[ui.button, { flexDirection: 'row', gap: 8, opacity: busy ? 0.7 : 1 }]} accessibilityRole="button"><MaterialCommunityIcons name={initial ? 'content-save-outline' : 'send-outline'} size={20} color="white" /><Text style={ui.buttonText}>{busy ? 'Saving...' : initial ? 'Save changes' : 'Post item'}</Text></MotionPressable>
        </View>
      </View>
    </View>}
    <MapPicker key={`${point?.latitude ?? 'new'}-${point?.longitude ?? 'new'}-${mapOpen}`} visible={mapOpen} value={point} onClose={() => setMapOpen(false)} onSelect={setPoint} />
    <PhotoPreview photos={photos.map(photo => photo.uri)} index={previewIndex} onClose={() => setPreviewIndex(null)} />
  </KeyboardAvoidingView>
}
