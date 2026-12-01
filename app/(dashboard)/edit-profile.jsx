import { MotionPressable } from '../../components/MotionUI'
import { useCallback, useState } from 'react'
import { ActivityIndicator, BackHandler, Image, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import { useUser } from '../../hooks/useUser'
import { DEFAULT_AVATAR, imageUrl, removeImage, uploadImage } from '../../lib/data'
import { supabase } from '../../lib/supabase'
import { C, ui } from '../../components/AppUI'
import { errorMessage } from '../../lib/errors'
import { Avatar, PageHeader } from '../../components/AccountUI'
import { useToast } from '../../components/Toast'

export default function EditProfile({ onBack }) {
  const router = useRouter(); const { from } = useLocalSearchParams(); const insets = useSafeAreaInsets(); const { user, updateUser } = useUser(); const toast = useToast()
  const [first, setFirst] = useState(user?.firstName || ''); const [last, setLast] = useState(user?.lastName || ''); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [message, setMessage] = useState('')
  const goBack = useCallback(() => { if (onBack) onBack(); else router.navigate(from === 'settings' ? '/(dashboard)/settings' : '/(dashboard)/profile') }, [onBack, from, router])
  useFocusEffect(useCallback(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true }); return () => sub.remove() }, [goBack]))
  async function save() { setMessage(''); if (!first.trim() || !last.trim()) return setError('Enter your first and last name.'); setBusy(true); setError(''); try { const { error: e } = await supabase.from('profiles').update({ first_name: first.trim(), last_name: last.trim() }).eq('id', user.id).select('id').single(); if (e) throw e; updateUser({ firstName: first.trim(), lastName: last.trim() }); setMessage(''); toast('Profile updated.') } catch (e) { const message = errorMessage(e, 'Could not update your profile. Please try again.'); setError(message); toast(message, 'error') } finally { setBusy(false) } }
  async function photo() { setError(''); setMessage(''); let path; try { const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 }); if (result.canceled || !result.assets?.length) return; setBusy(true); path = await uploadImage('avatars', user.id, result.assets[0]); const { error: e } = await supabase.from('profiles').update({ avatar_path: path }).eq('id', user.id).select('id').single(); if (e) throw e; const url = await imageUrl('avatars', path); await removeImage('avatars', user.avatarPath); updateUser({ profilePic: url, avatarPath: path }); path = null; setMessage(''); toast('Profile photo updated.') } catch (e) { if (path) console.warn('Avatar may need cleanup after an uncertain save.'); const message = errorMessage(e, e?.message?.startsWith('Please choose') || e?.message?.startsWith('The selected image') ? e.message : 'Could not update your photo. Check photo permissions and try again.'); setError(message); toast(message, 'error') } finally { setBusy(false) } }
  return <KeyboardAvoidingView style={ui.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.content, { paddingTop: insets.top }]}><PageHeader title="Edit profile" onBack={goBack} /><TouchableOpacity style={{ alignItems: 'center', marginBottom: 20 }} onPress={photo} disabled={busy}><Avatar uri={user?.profilePic} size={112} /><Text style={{ color: C.green, fontWeight: '700', marginTop: 10 }}>Change photo</Text></TouchableOpacity><Text style={ui.label}>First name</Text><TextInput style={ui.input} value={first} onChangeText={setFirst} maxLength={80} /><Text style={ui.label}>Last name</Text><TextInput style={ui.input} value={last} onChangeText={setLast} maxLength={80} />{!!error && <Text style={ui.error}>{error}</Text>}{!!message && <Text style={{ color: C.green, marginTop: 10 }}>{message}</Text>}<MotionPressable style={[ui.button, { marginTop: 20 }]} disabled={busy} onPress={save} accessibilityRole="button"><Text style={ui.buttonText}>{busy ? 'Saving...' : 'Save changes'}</Text></MotionPressable></ScrollView></KeyboardAvoidingView>
}
