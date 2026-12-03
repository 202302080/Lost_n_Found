import { useCallback, useState } from 'react'
import { BackHandler, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { KeyboardAvoidingView, KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { useKeyboardOcclusion } from '../../hooks/useKeyboardOcclusion'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as ImagePicker from 'expo-image-picker'
import { Avatar, PageHeader } from '../../components/AccountUI'
import { C, ui } from '../../components/AppUI'
import { MotionPressable } from '../../components/MotionUI'
import { useToast } from '../../components/Toast'
import { useUser } from '../../hooks/useUser'
import { imageUrl, removeImage, uploadImage } from '../../lib/data'
import { errorMessage } from '../../lib/errors'
import { footerBottomPadding } from '../../lib/safeArea'
import { supabase } from '../../lib/supabase'

export default function EditProfile({ onBack }) {
  const { keyboardOpen } = useKeyboardOcclusion()
  const [footerHeight, setFooterHeight] = useState(0)
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { user, updateUser } = useUser()
  const toast = useToast()
  const [first, setFirst] = useState(user?.firstName || '')
  const [last, setLast] = useState(user?.lastName || '')
  const [selectedPhoto, setSelectedPhoto] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const hasChanges = !!selectedPhoto || first.trim() !== (user?.firstName || '').trim() || last.trim() !== (user?.lastName || '').trim()
  const goBack = useCallback(() => {
    if (onBack) onBack()
    else if (router.canGoBack()) router.back()
    else router.replace('/(dashboard)/profile')
  }, [onBack, router])

  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true })
    return () => sub.remove()
  }, [goBack]))

  async function save() {
    if (!first.trim() || !last.trim()) { setError('Enter your first and last name.'); return }
    setBusy(true); setError('')
    let path
    try {
      if (selectedPhoto) path = await uploadImage('avatars', user.id, selectedPhoto)
      const url = path ? await imageUrl('avatars', path) : null
      const changes = { first_name: first.trim(), last_name: last.trim(), ...(path ? { avatar_path: path } : {}) }
      const { error: err } = await supabase.from('profiles').update(changes).eq('id', user.id).select('id').single()
      if (err) throw err
      updateUser({ firstName: first.trim(), lastName: last.trim(), ...(path ? { profilePic: url, avatarPath: path } : {}) })
      setSelectedPhoto(null)
      if (path && user.avatarPath) {
        try { await removeImage('avatars', user.avatarPath) }
        catch { console.warn('Could not remove the previous profile photo.') }
      }
      toast('Profile updated.')
    } catch (err) {
      if (path) console.warn('Avatar may need cleanup after an uncertain save.')
      const text = errorMessage(err, 'Could not update your profile. Please try again.')
      setError(text); toast(text, 'error')
    } finally { setBusy(false) }
  }

  async function photo() {
    setError('')
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 })
      if (result.canceled || !result.assets?.length) return
      setSelectedPhoto(result.assets[0])
    } catch (err) {
      const text = errorMessage(err, 'Could not update your photo. Check photo permissions and try again.')
      setError(text); toast(text, 'error')
    }
  }

  return <KeyboardAvoidingView style={ui.page} behavior="padding" automaticOffset>
    <KeyboardAwareScrollView bottomOffset={(hasChanges ? footerHeight : 0) + 16} keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.content, { paddingTop: 0 }]}>
      <PageHeader title="Edit profile" onBack={goBack} />
      <TouchableOpacity style={{ alignItems: 'center', marginBottom: 20 }} onPress={photo} disabled={busy} accessibilityRole="button" accessibilityLabel="Change profile photo">
        <Avatar uri={selectedPhoto?.uri || user?.profilePic} size={104} />
        <Text style={{ color: C.green, fontWeight: '700', marginTop: 10 }}>Change photo</Text>
      </TouchableOpacity>
      <Text style={ui.label}>First name</Text>
      <TextInput style={ui.input} value={first} onChangeText={setFirst} editable={!busy} maxLength={80} autoCapitalize="words" accessibilityLabel="First name" />
      <Text style={ui.label}>Last name</Text>
      <TextInput style={ui.input} value={last} onChangeText={setLast} editable={!busy} maxLength={80} autoCapitalize="words" accessibilityLabel="Last name" />
      <Text style={ui.label}>CVSU email</Text>
      <TextInput style={[ui.input, { backgroundColor: '#efeee9', color: C.muted }]} value={user?.email || ''} editable={false} selectTextOnFocus={false} accessibilityLabel="CVSU email, read only" />
      <Text style={[ui.muted, { marginTop: 7 }]}>Your verified email cannot be changed here.</Text>
      {!!error && <Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>}

    </KeyboardAwareScrollView>
    {hasChanges && <View onLayout={event => setFooterHeight(event.nativeEvent.layout.height)} style={{ backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.line, paddingHorizontal: 16, paddingTop: 10, paddingBottom: keyboardOpen ? 10 : footerBottomPadding(insets.bottom) }}><View style={{ width: '100%', maxWidth: 588, alignSelf: 'center' }}><MotionPressable style={ui.button} disabled={busy} onPress={save} accessibilityRole="button"><Text style={ui.buttonText}>{busy ? 'Saving...' : 'Save changes'}</Text></MotionPressable></View></View>}
  </KeyboardAvoidingView>
}
