import { useCallback, useState } from 'react'
import { ActivityIndicator, Alert, BackHandler, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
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

function sessionName(session) {
  if (session.is_current) return 'This device'
  const agent = (session.user_agent || '').toLowerCase()
  if (agent.includes('android')) return 'Android device'
  if (/iphone|ipad|ios/.test(agent)) return 'iPhone or iPad'
  if (agent.includes('windows')) return 'Windows device'
  if (agent.includes('macintosh')) return 'Mac'
  return 'Other session'
}

export default function EditProfile({ onBack }) {
  const router = useRouter()
  const { from } = useLocalSearchParams()
  const insets = useSafeAreaInsets()
  const { user, updateUser } = useUser()
  const toast = useToast()
  const [first, setFirst] = useState(user?.firstName || '')
  const [last, setLast] = useState(user?.lastName || '')
  const [selectedPhoto, setSelectedPhoto] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sessions, setSessions] = useState([])
  const [sessionsLoading, setSessionsLoading] = useState(true)
  const [sessionsError, setSessionsError] = useState('')
  const [revoking, setRevoking] = useState(false)
  const hasChanges = !!selectedPhoto || first.trim() !== (user?.firstName || '').trim() || last.trim() !== (user?.lastName || '').trim()
  const goBack = useCallback(() => {
    if (onBack) onBack()
    else if (router.canGoBack()) router.back()
    else router.replace(from === 'settings' ? '/(dashboard)/settings' : '/(dashboard)/profile')
  }, [onBack, from, router])

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true)
    setSessionsError('')
    try {
      const { data, error: err } = await supabase.rpc('get_my_sessions')
      if (err) throw err
      setSessions(data || [])
    } catch (err) {
      setSessionsError('Could not load sessions. Please try again.')
    } finally { setSessionsLoading(false) }
  }, [])

  useFocusEffect(useCallback(() => {
    loadSessions()
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true })
    return () => sub.remove()
  }, [goBack, loadSessions]))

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

  function confirmSignOutOthers() {
    Alert.alert('Sign out other sessions?', 'Your current session will stay signed in. Other devices may remain active until their access tokens expire.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out others', style: 'destructive', onPress: async () => {
        setRevoking(true)
        try {
          const { error: err } = await supabase.auth.signOut({ scope: 'others' })
          if (err) throw err
          toast('Other sessions signed out.')
          await loadSessions()
        } catch (err) { toast(errorMessage(err, 'Could not sign out other sessions.'), 'error') }
        finally { setRevoking(false) }
      } },
    ])
  }

  return <KeyboardAvoidingView style={ui.page} behavior="padding" automaticOffset>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.content, { paddingTop: 0 }]}>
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

      <Text style={[ui.heading, { fontSize: 17, marginTop: 26, marginBottom: 10 }]}>Security</Text>
      <TouchableOpacity style={[ui.card, ui.row, { padding: 14, gap: 12 }]} accessibilityRole="button" onPress={() => router.push({ pathname: '/reset-password', params: { email: user.email, from: 'edit-profile' } })}>
        <Ionicons name="lock-closed-outline" size={22} color={C.green} />
        <View style={{ flex: 1 }}><Text style={{ color: C.text, fontWeight: '700', fontSize: 15 }}>Change password</Text><Text style={[ui.muted, { marginTop: 3 }]}>Verify with a code sent to your email</Text></View>
        <Ionicons name="chevron-forward" size={20} color={C.muted} />
      </TouchableOpacity>

      <Text style={[ui.heading, { fontSize: 17, marginTop: 12, marginBottom: 6 }]}>Active sessions</Text>
      <Text style={[ui.muted, { lineHeight: 20, marginBottom: 12 }]}>Sessions signed in to your account. Device details may be limited.</Text>
      {sessionsLoading ? <ActivityIndicator color={C.green} style={{ marginVertical: 16 }} /> : sessionsError ? <View style={[ui.card, { padding: 14 }]}><Text style={ui.error}>{sessionsError}</Text><TouchableOpacity onPress={loadSessions} accessibilityRole="button"><Text style={{ color: C.green, fontWeight: '700', paddingVertical: 8 }}>Try again</Text></TouchableOpacity></View> : sessions.length === 0 ? <Text style={[ui.muted, { marginBottom: 12 }]}>No sessions available.</Text> : sessions.map(session => <View key={session.id} style={[ui.card, ui.row, { padding: 14, gap: 12 }]}><Ionicons name={session.is_current && Platform.OS === 'web' ? 'desktop-outline' : 'phone-portrait-outline'} size={22} color={C.green} /><View style={{ flex: 1 }}><Text style={{ color: C.text, fontWeight: '700' }}>{sessionName(session)}</Text><Text style={[ui.muted, { marginTop: 4 }]}>{session.is_current ? 'Current session' : 'Signed in' }{session.updated_at ? ` · Updated ${new Date(session.updated_at).toLocaleDateString()}` : ''}</Text></View></View>)}
      {!sessionsLoading && !sessionsError && sessions.some(session => !session.is_current) && <TouchableOpacity accessibilityRole="button" onPress={confirmSignOutOthers} disabled={revoking} style={{ alignSelf: 'flex-start', paddingVertical: 10 }}><Text style={{ color: C.green, fontWeight: '700' }}>{revoking ? 'Signing out...' : 'Sign out other sessions'}</Text></TouchableOpacity>}
    </ScrollView>
    {hasChanges && <View style={{ backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.line, paddingHorizontal: 16, paddingTop: 10, paddingBottom: footerBottomPadding(insets.bottom) }}><View style={{ width: '100%', maxWidth: 588, alignSelf: 'center' }}><MotionPressable style={ui.button} disabled={busy} onPress={save} accessibilityRole="button"><Text style={ui.buttonText}>{busy ? 'Saving...' : 'Save changes'}</Text></MotionPressable></View></View>}
  </KeyboardAvoidingView>
}
