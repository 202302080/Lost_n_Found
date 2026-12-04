import { useCallback, useEffect, useRef, useState } from 'react'
import { Image, Modal, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router'
import { KeyboardAvoidingView, KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { C, ui } from '../../../components/AppUI'
import { DetailSkeleton } from '../../../components/MotionUI'
import { useKeyboardOcclusion } from '../../../hooks/useKeyboardOcclusion'
import { useUser } from '../../../hooks/useUser'
import { getPost } from '../../../lib/data'
import { errorMessage } from '../../../lib/errors'
import { footerBottomPadding } from '../../../lib/safeArea'
import { supabase } from '../../../lib/supabase'

export default function RespondToPost() {
  const { id } = useLocalSearchParams()
  const router = useRouter(); const insets = useSafeAreaInsets()
  const { user } = useUser(); const { keyboardOpen } = useKeyboardOcclusion()
  const [post, setPost] = useState(null); const [loading, setLoading] = useState(true); const [error, setError] = useState('')
  const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false); const [requestId, setRequestId] = useState(null)
  const [contact, setContact] = useState(''); const [messenger, setMessenger] = useState('')
  const [existingRequest, setExistingRequest] = useState(null); const [discardAction, setDiscardAction] = useState(null); const [allowLeave, setAllowLeave] = useState(false)
  const [footerHeight, setFooterHeight] = useState(0); const busyRef = useRef(false)
  const load = useCallback(async () => {
    if (typeof id !== 'string') { setError('This post is unavailable.'); setLoading(false); return }
    setLoading(true); setError('')
    try { setPost(await getPost(id)) }
    catch (e) { setError(errorMessage(e, 'Could not load this post. Please try again.')) }
    finally { setLoading(false) }
  }, [id])
  useEffect(() => { load() }, [load])
  usePreventRemove(!allowLeave && (!!message.length || !!contact.length || !!messenger.length || busy), ({ repeat }) => { if (!busyRef.current) setDiscardAction(() => repeat) })
  useEffect(() => { if (allowLeave && discardAction) { const repeat = discardAction; setDiscardAction(null); repeat() } }, [allowLeave, discardAction])
  const goBack = () => { if (router.canGoBack()) router.back(); else router.replace('/(dashboard)/feed') }
  async function send() {
    if (busyRef.current || !post) return
    if (message.trim().length < 10) { setError('Please provide at least 10 characters.'); return }
    if (!/^09[0-9]{9}$/.test(contact)) { setError('Enter an 11-digit Philippine mobile number starting with 09.'); return }
    if (!messenger.trim()) { setError('Enter your Messenger account.'); return }
    busyRef.current = true; setBusy(true); setError(''); setExistingRequest(null)
    try {
      const { data, error: err } = await supabase.rpc('create_post_claim_with_contact', { p_post_id: post.id, p_details: message.trim(), p_contact: contact, p_messenger: messenger.trim() })
      if (err) throw err
      if (!data) throw new Error('Request ID unavailable')
      setMessage(''); setContact(''); setMessenger(''); setRequestId(data)
    } catch (e) {
      if (e.code === '23505' || e.message === 'A handover is already in progress.' || e.message === 'An active request already exists for this item.') {
        const { data: state } = await supabase.rpc('get_post_request_state', { p_post_id: post.id }).maybeSingle()
        if (state?.own_claim_id) { setExistingRequest(state.own_claim_id); setError('You already have an active request for this post.'); return }
        if (state?.handover_in_progress) { setError('A handover is already in progress for this post.'); return }
      }
      setError(errorMessage(e, 'Could not send your request. Please try again.'))
    } finally { busyRef.current = false; setBusy(false) }
  }
  const canRespond = post && post.user_id !== user?.id && post.status === 'active'
  return <KeyboardAvoidingView style={ui.page} behavior="padding" automaticOffset>
    <KeyboardAwareScrollView bottomOffset={footerHeight + 16} keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.content, { paddingTop: 14, paddingBottom: 24, flexGrow: 1 }]}>
      <View style={[ui.row, { gap: 8, marginBottom: 20 }]}><TouchableOpacity onPress={goBack} accessibilityRole="button" accessibilityLabel="Back" style={{ width: 44, height: 48, marginLeft: -10, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text accessibilityRole="header" style={[ui.title, { fontSize: 24, flex: 1 }]}>{requestId ? 'Request sent' : post?.type === 'found' ? 'Request this item' : 'I found this item'}</Text></View>
      {loading ? <DetailSkeleton request /> : post ? <>
        <View style={[ui.row, { backgroundColor: C.group, borderRadius: 16, padding: 12, gap: 12, marginBottom: 24 }]}>{post.imageUrl ? <Image source={{ uri: post.imageUrl }} style={{ width: 64, height: 64, borderRadius: 10, backgroundColor: C.line }} /> : <View style={{ width: 64, height: 64, borderRadius: 10, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="image-outline" size={25} color={C.muted} /></View>}<View style={{ flex: 1, minWidth: 0 }}><Text style={[ui.muted, { fontSize: 12 }]}>{post.type === 'found' ? 'Found item' : 'Lost item'}</Text><Text style={[ui.heading, { fontSize: 16, marginTop: 4 }]} numberOfLines={2}>{post.item}</Text><Text style={[ui.muted, { marginTop: 4 }]} numberOfLines={1}>{post.location}</Text></View></View>
        {requestId ? <View style={{ alignItems: 'center', paddingVertical: 24 }}><View style={{ width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: C.sage }}><Ionicons name="checkmark" size={32} color={C.green} /></View><Text style={[ui.heading, { marginTop: 18, textAlign: 'center' }]}>Your request was sent</Text><Text style={[ui.muted, { marginTop: 8, lineHeight: 21, textAlign: 'center' }]}>You can follow its progress and contact the poster in your request.</Text></View> : <>
          <Text style={[ui.heading, { fontSize: 18, marginBottom: 8 }]}>Your message</Text><Text style={[ui.muted, { lineHeight: 21, marginBottom: 14 }]}>{post.type === 'found' ? 'Describe a detail not shown in the post so the finder can help verify that the item is yours.' : 'Tell the poster where or how you found the item so they can recognize it.'}</Text>
          <TextInput multiline maxLength={1000} value={message} onChangeText={value => { setMessage(value); if (error) setError('') }} editable={!busy && !!canRespond} accessibilityLabel="Your message, at least 10 characters" placeholder={post.type === 'found' ? 'Describe a detail about the item' : 'Where or how did you find it?'} style={[ui.input, { minHeight: 140, textAlignVertical: 'top' }]} /><Text style={[ui.muted, { fontSize: 12, marginTop: 8, textAlign: 'right' }]}>{message.length} / 1000 · At least 10 characters</Text>
          <Text style={[ui.heading, { fontSize: 18, marginTop: 24, marginBottom: 4 }]}>Your contact details</Text><Text style={[ui.muted, { lineHeight: 20, marginBottom: 6 }]}>The poster can see these after accepting your request.</Text>
          <Text style={ui.label}>Contact number</Text><TextInput value={contact} onChangeText={value => setContact(value.replace(/\D/g, '').slice(0, 11))} editable={!busy && !!canRespond} keyboardType="number-pad" maxLength={11} accessibilityLabel="Contact number, 11 digits starting with 09" placeholder="09XXXXXXXXX" style={ui.input} />
          <Text style={ui.label}>Messenger account</Text><TextInput value={messenger} onChangeText={setMessenger} editable={!busy && !!canRespond} maxLength={200} accessibilityLabel="Messenger account" placeholder="Messenger name" style={ui.input} />
          <View style={[ui.row, { alignItems: 'flex-start', gap: 10, backgroundColor: C.group, borderRadius: 14, padding: 14, marginTop: 20 }]}><Ionicons name="lock-closed-outline" size={19} color={C.green} /><Text style={[ui.muted, { flex: 1, lineHeight: 20 }]}>Only you and the poster can see this request. Avoid sharing sensitive information. Some offensive words are masked.</Text></View>
          {!canRespond && <Text style={ui.error}>{post.user_id === user?.id ? 'You cannot respond to your own post.' : 'This post is no longer active.'}</Text>}
        </>}
      </> : null}
      {!!error && <Text style={[ui.error, { marginTop: 14 }]} accessibilityLiveRegion="polite">{error}</Text>}
      {!loading && !post && <TouchableOpacity style={[ui.outline, { marginTop: 12 }]} onPress={load} accessibilityRole="button"><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity>}
    </KeyboardAwareScrollView>
    {(requestId || canRespond) && <View onLayout={event => setFooterHeight(event.nativeEvent.layout.height)} style={{ backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.line, paddingHorizontal: 16, paddingTop: 10, paddingBottom: keyboardOpen ? 10 : footerBottomPadding(insets.bottom) }}><View style={{ width: '100%', maxWidth: 588, alignSelf: 'center', gap: 8 }}><TouchableOpacity accessibilityRole="button" disabled={busy} style={ui.button} onPress={requestId ? () => router.replace({ pathname: '/(dashboard)/request/[id]', params: { id: requestId } }) : send}><Text style={ui.buttonText}>{requestId ? 'View your request' : busy ? 'Sending...' : 'Send request'}</Text></TouchableOpacity>{existingRequest && <TouchableOpacity accessibilityRole="button" style={ui.outline} onPress={() => router.push({ pathname: '/(dashboard)/request/[id]', params: { id: existingRequest } })}><Text style={{ color: C.green, fontWeight: '700' }}>View existing request</Text></TouchableOpacity>}</View></View>}
    <Modal visible={!!discardAction && !allowLeave} transparent animationType="fade" onRequestClose={() => setDiscardAction(null)}><View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#0008' }}><View style={[ui.card, { padding: 20 }]}><Text style={ui.heading}>Discard your message?</Text><Text style={[ui.muted, { lineHeight: 21, marginVertical: 14 }]}>Your message has not been sent.</Text><TouchableOpacity accessibilityRole="button" style={ui.button} onPress={() => setDiscardAction(null)}><Text style={ui.buttonText}>Keep writing</Text></TouchableOpacity><TouchableOpacity accessibilityRole="button" style={[ui.outline, { marginTop: 10 }]} onPress={() => setAllowLeave(true)}><Text style={{ color: C.text, fontWeight: '700' }}>Discard message</Text></TouchableOpacity></View></View></Modal>
  </KeyboardAvoidingView>
}
