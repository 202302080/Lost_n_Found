import { useEffect, useRef, useState } from 'react'
import { ActionSheetIOS, Alert, Keyboard, Platform, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { KeyboardAwareScrollView, KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as ImagePicker from 'expo-image-picker'
import MfaSettings from './MfaSettings'
import { Avatar, PageHeader } from './AccountUI'
import { C, ui } from './AppUI'
import { useKeyboardOcclusion } from '../hooks/useKeyboardOcclusion'
import { useUser } from '../hooks/useUser'
import { footerBottomPadding } from '../lib/safeArea'
import { imageUrl, uploadImage } from '../lib/data'
import { errorMessage } from '../lib/errors'
import { supabase } from '../lib/supabase'

export default function ProfileSetup({ onboarding = false }) {
  const router = useRouter(); const insets = useSafeAreaInsets(); const { user, updateUser } = useUser()
  const { keyboardOpen } = useKeyboardOcclusion()
  const [stage, setStage] = useState('profile')
  const [contact, setContact] = useState(''); const [messenger, setMessenger] = useState('')
  const [photo, setPhoto] = useState(null); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [loaded, setLoaded] = useState(false); const [sources, setSources] = useState(false); const [footerHeight, setFooterHeight] = useState(0)
  const picking = useRef(false)
  useEffect(() => { let current = true; supabase.rpc('get_my_profile_contact').maybeSingle().then(({ data, error: err }) => { if (!current) return; if (err) setError(errorMessage(err, 'Could not load your contact details.')); else { setContact(data?.contact || ''); setMessenger(data?.messenger || ''); setLoaded(true) } }).catch(() => { if (current) setError('Could not load your contact details. Please reopen this screen.') }); return () => { current = false } }, [])
  function choosePhoto() {
    Keyboard.dismiss()
    if (picking.current || busy) return
    if (Platform.OS === 'ios') ActionSheetIOS.showActionSheetWithOptions({ options: ['Cancel', 'Take photo', 'Choose from gallery'], cancelButtonIndex: 0 }, index => { if (index === 1) pick('camera'); if (index === 2) pick('gallery') })
    else if (Platform.OS === 'android') Alert.alert('Profile photo', 'Choose a photo source', [{ text: 'Camera', onPress: () => pick('camera') }, { text: 'Gallery', onPress: () => pick('gallery') }, { text: 'Cancel', style: 'cancel' }])
    else setSources(value => !value)
  }
  async function pick(source) {
    if (picking.current) return
    picking.current = true; setSources(false); setError('')
    try {
      if (source === 'camera' && Platform.OS !== 'web' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error('Allow camera access in your device settings to take a photo.')
      const options = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 }
      const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options)
      if (!result.canceled && result.assets?.length) setPhoto(result.assets[0])
    } catch (e) { setError(errorMessage(e, 'Could not open photos. Please try again.')) } finally { picking.current = false }
  }
  async function save() {
    if (busy || !loaded) return
    if (!/^09[0-9]{9}$/.test(contact)) return setError('Enter an 11-digit Philippine mobile number starting with 09.')
    if (!messenger.trim()) return setError('Enter your Messenger account.')
    setBusy(true); setError('')
    try {
      if (photo) {
        const path = await uploadImage('avatars', user.id, photo)
        const { error: photoError } = await supabase.from('profiles').update({ avatar_path: path }).eq('id', user.id).select('id').single()
        if (photoError) throw photoError
        updateUser({ avatarPath: path, profilePic: await imageUrl('avatars', path) }); setPhoto(null)
      }
      const { error: contactError } = await supabase.rpc('save_my_profile_contact', { p_contact: contact, p_messenger: messenger.trim() })
      if (contactError) throw contactError
      if (onboarding) setStage('mfa')
      else router.canGoBack() ? router.back() : router.replace('/(dashboard)/profile')
    } catch (e) { setError(errorMessage(e, 'Could not save your details. Please try again.')) } finally { setBusy(false) }
  }
  async function complete() {
    if (busy) return
    setBusy(true); setError('')
    try {
      const { error: completeError } = await supabase.rpc('complete_profile_onboarding')
      if (completeError) throw completeError
      updateUser({ onboardingCompleted: true }); router.replace('/(dashboard)/feed')
    } catch (e) { setError(errorMessage(e, 'Could not complete setup. Please try again.')) } finally { setBusy(false) }
  }
  if (onboarding && stage === 'mfa') return <MfaSettings onboarding onContinue={complete} continueBusy={busy} continueError={error} />
  return <KeyboardAvoidingView style={ui.page} behavior="padding" automaticOffset>
    <KeyboardAwareScrollView bottomOffset={footerHeight + 16} keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.content, { paddingTop: 0, paddingBottom: 24 }]}>
      <PageHeader title={onboarding ? 'Set up your profile' : 'Contact details'} onBack={onboarding ? undefined : () => router.canGoBack() ? router.back() : router.replace('/(dashboard)/profile')} />
      <Text style={[ui.muted, { lineHeight: 21, marginBottom: 14 }]}>{onboarding ? 'Add your contact details and an optional profile photo. Your contact details are shared with the other participant only during an accepted handover.' : 'These details are used for new posts and requests. They are shared with the other participant during an accepted handover.'}</Text>
      {onboarding && <><TouchableOpacity accessibilityRole="button" accessibilityLabel="Change profile photo" onPress={choosePhoto} disabled={busy} style={{ alignItems: 'center', marginBottom: 16 }}><Avatar uri={photo?.uri || user?.profilePic} size={96} /><Text style={{ color: C.green, fontWeight: '700', marginTop: 8 }}>Add profile photo (optional)</Text></TouchableOpacity>{sources && <View style={[ui.row, { gap: 8 }]}><TouchableOpacity style={[ui.outline, { flex: 1 }]} onPress={() => pick('camera')} accessibilityRole="button"><Text>Camera</Text></TouchableOpacity><TouchableOpacity style={[ui.outline, { flex: 1 }]} onPress={() => pick('gallery')} accessibilityRole="button"><Text>Gallery</Text></TouchableOpacity></View>}</>}
      <Text style={ui.label}>Contact number</Text><TextInput style={ui.input} value={contact} onChangeText={value => setContact(value.replace(/\D/g, '').slice(0, 11))} editable={!busy} keyboardType="number-pad" maxLength={11} placeholder="09XXXXXXXXX" accessibilityLabel="Contact number, 11 digits starting with 09" />
      <Text style={ui.label}>Messenger account</Text><TextInput style={ui.input} value={messenger} onChangeText={setMessenger} editable={!busy} maxLength={200} placeholder="Messenger name" accessibilityLabel="Messenger account" />
      {!!error && <Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>}
    </KeyboardAwareScrollView>
    <View onLayout={event => setFooterHeight(event.nativeEvent.layout.height)} style={{ borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg, paddingHorizontal: 16, paddingTop: 10, paddingBottom: keyboardOpen ? 10 : footerBottomPadding(insets.bottom) }}><View style={{ width: '100%', maxWidth: 588, alignSelf: 'center' }}><TouchableOpacity style={ui.button} disabled={busy || !loaded} onPress={save} accessibilityRole="button" accessibilityState={{ disabled: busy || !loaded }}><Text style={ui.buttonText}>{busy ? 'Saving...' : onboarding ? 'Continue' : 'Save details'}</Text></TouchableOpacity></View></View>
  </KeyboardAvoidingView>
}
