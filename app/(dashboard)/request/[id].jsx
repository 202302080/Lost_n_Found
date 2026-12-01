import { useCallback, useState } from 'react'
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { Avatar } from '../../../components/AccountUI'
import { C, ui } from '../../../components/AppUI'
import { DetailSkeleton } from '../../../components/MotionUI'
import { useToast } from '../../../components/Toast'
import { imageUrl } from '../../../lib/data'
import { errorMessage } from '../../../lib/errors'
import { supabase } from '../../../lib/supabase'
import { useUser } from '../../../hooks/useUser'

const labels = { accept: 'Accept request', reject: 'Decline', cancel: 'Cancel request', confirm: 'Confirm handover' }
const descriptions = { accept: 'Accept this request? Use the private conversation to arrange a safe handover.', reject: 'Decline this request?', cancel: 'Cancel this request or handover?', confirm: 'Confirm that the handover has happened? Both people must confirm before the post is marked returned.' }
export default function RequestDetails() {
  const { id } = useLocalSearchParams(); const router = useRouter(); const insets = useSafeAreaInsets(); const { user, notifyPostsChanged } = useUser(); const toast = useToast()
  const [claim, setClaim] = useState(null); const [messages, setMessages] = useState([]); const [avatar, setAvatar] = useState(null); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [body, setBody] = useState(''); const [action, setAction] = useState(null)
  const load = useCallback(async () => {
    if (typeof id !== 'string') return
    setError('')
    try {
      const [c, m] = await Promise.all([
        supabase.from('post_claims').select('*,posts(id,item,type,status),poster:profiles!post_claims_poster_id_fkey(first_name,last_name,avatar_path),requester:profiles!post_claims_requester_id_fkey(first_name,last_name,avatar_path)').eq('id', id).maybeSingle(),
        supabase.from('claim_messages').select('id,sender_id,body,created_at').eq('claim_id', id).order('created_at').order('id'),
      ])
      if (c.error) throw c.error; if (m.error) throw m.error
      if (!c.data) throw new Error('Request not found.')
      const other = c.data.poster_id === user.id ? c.data.requester : c.data.poster
      const url = await imageUrl('avatars', other?.avatar_path)
      setClaim(c.data); setMessages(m.data); setAvatar(url)
    } catch (e) { setError(errorMessage(e, 'Could not load this request. Please try again.')) }
    finally { setLoading(false) }
  }, [id, user?.id])
  useFocusEffect(useCallback(() => { if (user?.id) load() }, [load, user?.id]))
  async function send() {
    if (!body.trim()) { setError('Enter a message first.'); return }
    setBusy(true); setError('')
    try { const { error: err } = await supabase.rpc('send_claim_message', { p_claim_id: id, p_body: body.trim() }); if (err) throw err; setBody(''); toast('Message sent.'); await load() }
    catch (e) { const message = errorMessage(e, 'Could not send your message. Please try again.'); setError(message); toast(message, 'error') } finally { setBusy(false) }
  }
  async function transition() {
    setBusy(true); setError('')
    try { const { error: err } = await supabase.rpc('transition_post_claim', { p_claim_id: id, p_action: action }); if (err) throw err; setAction(null); notifyPostsChanged(); toast('Request updated.'); await load() }
    catch (e) { const message = errorMessage(e, 'Could not update the request. Please try again.'); setError(message); setAction(null); toast(message, 'error') } finally { setBusy(false) }
  }
  const own = claim?.poster_id === user?.id; const other = own ? claim?.requester : claim?.poster; const otherId = own ? claim?.requester_id : claim?.poster_id
  const name = `${other?.first_name || ''} ${other?.last_name || ''}`.trim() || 'CVSU user'
  const myConfirmed = own ? claim?.poster_confirmed_at : claim?.requester_confirmed_at
  const otherConfirmed = own ? claim?.requester_confirmed_at : claim?.poster_confirmed_at
  const open = claim?.status === 'pending' || claim?.status === 'accepted'
  return <KeyboardAvoidingView style={ui.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.content, { paddingTop: insets.top + 14, paddingBottom: Math.max(insets.bottom, 24) }]}>
    <View style={[ui.row, { gap: 14, marginBottom: 20 }]}><TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} onPress={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/claims')}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text style={ui.heading}>Request details</Text></View>
    {loading && !claim ? <DetailSkeleton /> : <>
      {!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>{!claim && <TouchableOpacity style={ui.outline} onPress={load}><Text>Try again</Text></TouchableOpacity>}</View>}
      {claim && <>
        <TouchableOpacity style={[ui.card, { padding: 16 }]} onPress={() => router.push({ pathname: '/(dashboard)/post/[id]', params: { id: claim.post_id } })} accessibilityRole="button"><Text style={[ui.muted, { fontSize: 13 }]}>{claim.posts?.type === 'found' ? 'Found item' : 'Lost item'}</Text><Text style={[ui.heading, { marginTop: 4 }]}>{claim.posts?.item || 'Post'}</Text><Text style={{ color: C.green, fontWeight: '700', marginTop: 8, textTransform: 'capitalize' }}>{claim.status === 'completed' ? 'Returned' : claim.status}</Text></TouchableOpacity>
        <TouchableOpacity style={[ui.card, ui.row, { padding: 14, gap: 12 }]} accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/user/[id]', params: { id: otherId } })}><Avatar uri={avatar} size={48} /><View style={{ flex: 1 }}><Text style={{ color: C.text, fontWeight: '700' }}>{name}</Text><Text style={[ui.muted, { fontSize: 13, marginTop: 3 }]}>CVSU community</Text></View><Ionicons name="chevron-forward" size={20} color={C.muted} /></TouchableOpacity>
        <Text style={[ui.heading, { fontSize: 17, marginTop: 12, marginBottom: 10 }]}>Initial response</Text><View style={[ui.card, { padding: 14 }]}><Text style={{ color: C.text, lineHeight: 21 }}>{claim.details}</Text><Text style={[ui.muted, { fontSize: 12, marginTop: 8 }]}>{new Date(claim.created_at).toLocaleString()}</Text></View>
        {claim.status === 'accepted' && <Text style={[ui.muted, { lineHeight: 21, marginBottom: 12 }]}>{myConfirmed ? 'You confirmed the handover.' : 'You have not confirmed the handover.'}{'\n'}{otherConfirmed ? 'The other person confirmed.' : 'Waiting for the other person to confirm.'}</Text>}
        <View style={[ui.row, { marginTop: 8, marginBottom: 10, justifyContent: 'space-between' }]}><Text style={[ui.heading, { fontSize: 17 }]}>Private conversation</Text><TouchableOpacity onPress={load} accessibilityRole="button" accessibilityLabel="Refresh conversation" hitSlop={8}><Text style={{ color: C.green, fontWeight: '700' }}>Refresh</Text></TouchableOpacity></View><Text style={[ui.muted, { lineHeight: 20, marginBottom: 12 }]}>Ask about details not shown in the post. Avoid sharing passwords, ID numbers, or other sensitive information.</Text>
        {messages.map(message => <View key={message.id} style={[ui.card, { padding: 12, backgroundColor: message.sender_id === user.id ? C.sage : C.card }]}><Text style={{ color: C.green, fontWeight: '700', fontSize: 13 }}>{message.sender_id === user.id ? 'You' : name}</Text><Text style={{ color: C.text, lineHeight: 20, marginTop: 5 }}>{message.body}</Text><Text style={[ui.muted, { fontSize: 12, marginTop: 6 }]}>{new Date(message.created_at).toLocaleString()}</Text></View>)}
        {open && <><TextInput multiline maxLength={1000} value={body} onChangeText={setBody} placeholder="Ask for more details or reply" style={[ui.input, { minHeight: 80, textAlignVertical: 'top', marginTop: 4 }]} /><TouchableOpacity style={[ui.outline, { marginTop: 8 }]} disabled={busy} onPress={send} accessibilityRole="button"><Text style={{ color: C.green, fontWeight: '700' }}>{busy ? 'Please wait...' : 'Send message'}</Text></TouchableOpacity></>}
        <View style={{ gap: 8, marginTop: 20 }}>{(claim.status === 'pending' && own ? ['accept', 'reject'] : claim.status === 'pending' ? ['cancel'] : claim.status === 'accepted' ? [...(!myConfirmed ? ['confirm'] : []), 'cancel'] : []).map((value, index) => <TouchableOpacity key={value} style={index === 0 && value !== 'cancel' ? ui.button : ui.outline} onPress={() => setAction(value)} disabled={busy} accessibilityRole="button"><Text style={{ color: index === 0 && value !== 'cancel' ? 'white' : C.text, fontWeight: '700' }}>{labels[value]}</Text></TouchableOpacity>)}</View>
        {!!action && <View style={[ui.card, { padding: 16, marginTop: 12 }]}><Text style={ui.heading}>{labels[action]}?</Text><Text style={[ui.muted, { marginVertical: 12, lineHeight: 20 }]}>{descriptions[action]}</Text><TouchableOpacity style={ui.button} onPress={transition} disabled={busy}><Text style={ui.buttonText}>{busy ? 'Please wait...' : 'Yes, continue'}</Text></TouchableOpacity><TouchableOpacity style={[ui.outline, { marginTop: 8 }]} onPress={() => setAction(null)} disabled={busy}><Text>Cancel</Text></TouchableOpacity></View>}
      </>}
    </>}
  </ScrollView></KeyboardAvoidingView>
}
