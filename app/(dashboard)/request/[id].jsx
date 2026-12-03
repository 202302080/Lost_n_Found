import { footerBottomPadding } from '../../../lib/safeArea'
import { useCallback, useState } from 'react'
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { Avatar } from '../../../components/AccountUI'
import MessageBubble from '../../../components/MessageBubble'
import ReportContentModal from '../../../components/ReportContentModal'
import { C, ui } from '../../../components/AppUI'
import { DetailSkeleton } from '../../../components/MotionUI'
import { useToast } from '../../../components/Toast'
import { imageUrl } from '../../../lib/data'
import { errorMessage } from '../../../lib/errors'
import { supabase } from '../../../lib/supabase'
import { useUser } from '../../../hooks/useUser'
import { useTabletLayout } from '../../../lib/tabletLayout'

const labels = { accept: 'Accept request', reject: 'Decline', cancel: 'Cancel request', confirm: 'Confirm handover', reopen: 'Request to reopen', reopen_accept: 'Accept reopening', reopen_decline: 'Decline reopening' }
const descriptions = { accept: 'Accept this request? Use the private conversation to arrange a safe handover.', reject: 'Decline this request?', cancel: 'Cancel this request or handover?', confirm: 'Confirm that the handover has happened? Both people must confirm before the post is marked returned.', reopen: 'Ask the other participant to reopen this cancelled handover? They must agree before messaging resumes.', reopen_accept: 'Resume this handover? Both participants will need to confirm the handover again after the item is returned.', reopen_decline: 'Decline reopening? This request will remain cancelled.' }
export default function RequestDetails() {
  const { id } = useLocalSearchParams(); const router = useRouter(); const insets = useSafeAreaInsets(); const { user, notifyPostsChanged } = useUser(); const toast = useToast()
  const L = useTabletLayout({ portraitMaxWidth: 868 })
  const [claim, setClaim] = useState(null); const [reopenRequest, setReopenRequest] = useState(null); const [messages, setMessages] = useState([]); const [avatar, setAvatar] = useState(null); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [action, setAction] = useState(null); const [reportTarget, setReportTarget] = useState(null)
  const load = useCallback(async () => {
    if (typeof id !== 'string') return
    setError('')
    try {
      const [c, m, r] = await Promise.all([
        supabase.from('post_claims').select('*,posts(id,item,type,status),poster:profiles!post_claims_poster_id_fkey(first_name,last_name,avatar_path),requester:profiles!post_claims_requester_id_fkey(first_name,last_name,avatar_path)').eq('id', id).maybeSingle(),
        supabase.from('claim_messages').select('id,sender_id,body,created_at').eq('claim_id', id).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(3),
        supabase.from('claim_reopen_requests').select('id,proposed_by,status,created_at').eq('claim_id', id).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      ])
      if (c.error) throw c.error; if (m.error) throw m.error; if (r.error) throw r.error
      if (!c.data) throw new Error('Request not found.')
      const other = c.data.poster_id === user.id ? c.data.requester : c.data.poster
      const url = await imageUrl('avatars', other?.avatar_path)
      setClaim(c.data); setReopenRequest(r.data); setMessages([...m.data].reverse()); setAvatar(url)
    } catch (e) { setError(errorMessage(e, 'Could not load this request. Please try again.')) }
    finally { setLoading(false) }
  }, [id, user?.id])
  useFocusEffect(useCallback(() => { if (user?.id) load() }, [load, user?.id]))
  async function transition() {
    setBusy(true); setError('')
    try {
      const result = action === 'reopen' ? await supabase.rpc('request_claim_reopen', { p_claim_id: id }) : action === 'reopen_accept' || action === 'reopen_decline' ? await supabase.rpc('respond_claim_reopen', { p_claim_id: id, p_accept: action === 'reopen_accept' }) : await supabase.rpc('transition_post_claim', { p_claim_id: id, p_action: action })
      if (result.error) throw result.error
      setAction(null); notifyPostsChanged(); toast(action === 'reopen' ? 'Reopening request sent.' : action === 'reopen_accept' ? 'Handover reopened.' : action === 'reopen_decline' ? 'Reopening declined.' : 'Request updated.'); await load()
    }
    catch (e) { const message = errorMessage(e, 'Could not update the request. Please try again.'); setError(message); setAction(null); toast(message, 'error'); if (action?.startsWith('reopen')) await load() } finally { setBusy(false) }
  }
  const own = claim?.poster_id === user?.id; const other = own ? claim?.requester : claim?.poster; const otherId = own ? claim?.requester_id : claim?.poster_id
  const nameOf = person => `${person?.first_name || ''} ${person?.last_name || ''}`.trim() || 'CVSU user'
  const name = nameOf(other)
  const requesterName = nameOf(claim?.requester)
  const senderName = message => message.sender_id === user?.id ? `You (${nameOf(own ? claim?.poster : claim?.requester)})` : name
  const panel = { backgroundColor: C.card, borderWidth: 1, borderColor: '#e9e5df', borderRadius: 16, padding: L.tablet ? 20 : 16 }
  const pendingReopen = claim?.status === 'cancelled' && reopenRequest?.status === 'pending' ? reopenRequest : null
  const myConfirmed = own ? claim?.poster_confirmed_at : claim?.requester_confirmed_at
  const otherConfirmed = own ? claim?.requester_confirmed_at : claim?.poster_confirmed_at
  return <KeyboardAvoidingView style={ui.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.content, { paddingTop: 14, paddingBottom: Math.max(insets.bottom, 24) }, L.contentStyle]}>
    <View style={[ui.row, { gap: 14, marginBottom: 20 }]}><TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} onPress={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/claims')}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text style={ui.heading}>Request details</Text></View>
    {loading && !claim ? <DetailSkeleton request /> : <>
      {!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>{!claim && <TouchableOpacity style={ui.outline} onPress={load}><Text>Try again</Text></TouchableOpacity>}</View>}
      {claim && <View style={L.wide ? { flexDirection: 'row', gap: 28, alignItems: 'flex-start' } : null}><View style={L.wide ? { flex: 1, minWidth: 0 } : null}>
        <TouchableOpacity style={[ui.card, { padding: 16 }]} onPress={() => router.push({ pathname: '/(dashboard)/post/[id]', params: { id: claim.post_id } })} accessibilityRole="button"><Text style={[ui.muted, { fontSize: 13 }]}>{claim.posts?.type === 'found' ? 'Found item' : 'Lost item'}</Text><Text style={[ui.heading, { marginTop: 4 }]}>{claim.posts?.item || 'Post'}</Text><Text style={{ color: C.green, fontWeight: '700', marginTop: 8, textTransform: 'capitalize' }}>{claim.status === 'completed' ? 'Returned' : claim.status}</Text></TouchableOpacity>
        <TouchableOpacity style={[ui.card, ui.row, { padding: 14, gap: 12 }]} accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/user/[id]', params: { id: otherId } })}><Avatar uri={avatar} size={48} /><View style={{ flex: 1 }}><Text style={{ color: C.text, fontWeight: '700' }}>{name}</Text><Text style={[ui.muted, { fontSize: 13, marginTop: 3 }]}>CVSU community</Text></View><Ionicons name="chevron-forward" size={20} color={C.muted} /></TouchableOpacity>
        <Text style={[ui.heading, { fontSize: 17, marginTop: 12, marginBottom: 10 }]}>Initial response</Text><View style={[ui.card, { padding: 14 }]}><View style={[ui.row, { justifyContent: 'space-between', marginBottom: 6 }]}><Text style={{ color: C.green, fontWeight: '700', fontSize: 13, flex: 1 }}>{claim.requester_id === user?.id ? `You (${requesterName})` : requesterName}</Text>{claim.requester_id !== user?.id && <TouchableOpacity onPress={() => setReportTarget({ messageId: null })} accessibilityRole="button" accessibilityLabel="Report initial response" hitSlop={8}><MaterialCommunityIcons name="flag-outline" size={18} color={C.muted} /></TouchableOpacity>}</View><Text style={{ color: C.text, lineHeight: 21 }}>{claim.details}</Text><Text style={[ui.muted, { fontSize: 12, marginTop: 8 }]}>{new Date(claim.created_at).toLocaleString()}</Text></View>
        {claim.status === 'cancelled' && <View style={[ui.card, { padding: 14, marginTop: 12 }]}><Text style={[ui.heading, { fontSize: 16 }]}>Reopening</Text><Text style={[ui.muted, { marginTop: 6, lineHeight: 20 }]}>{pendingReopen ? pendingReopen.proposed_by === user.id ? 'Waiting for the other participant to respond to your reopening request.' : 'The other participant would like to reopen this handover.' : claim.posts?.status !== 'active' ? 'This post is no longer active, so this handover cannot be reopened.' : 'Either participant can ask to reopen. The other person must agree.'}</Text></View>}
        {claim.status === 'accepted' && <Text style={[ui.muted, { lineHeight: 21, marginBottom: 12 }]}>{myConfirmed ? 'You confirmed the handover.' : 'Confirm only after the item has been handed over.'}{'\n'}{otherConfirmed ? `${name} confirmed the handover.` : `Waiting for ${name} to confirm.`}{myConfirmed && !otherConfirmed ? '\nThe post will be marked returned after both people confirm.' : ''}</Text>}
        </View><View style={L.tablet ? [panel, L.wide ? { flex: 1, minWidth: 0 } : { marginTop: 12 }] : null}>
        <View style={[ui.row, { marginTop: L.tablet ? 0 : 8, marginBottom: 10, justifyContent: 'space-between' }]}><Text style={[ui.heading, { fontSize: 17 }]}>Private conversation</Text><TouchableOpacity onPress={() => router.push({ pathname: '/(dashboard)/conversation/[id]', params: { id } })} accessibilityRole="button" hitSlop={8}><Text style={{ color: C.green, fontWeight: '700' }}>View all</Text></TouchableOpacity></View><Text style={[ui.muted, { lineHeight: 20, marginBottom: 12 }]}>Ask about details not shown in the post. Avoid sharing passwords, ID numbers, or other sensitive information.</Text>
        {messages.length ? messages.map(message => <MessageBubble key={message.id} message={message} mine={message.sender_id === user.id} sender={senderName(message)} />) : <Text style={[ui.muted, { marginBottom: 12 }]}>No messages yet.</Text>}
      </View></View>}
    </>}
  </ScrollView>
  {claim && (claim.status === 'pending' || claim.status === 'accepted') && <View style={{ borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg, paddingHorizontal: 16, paddingTop: 10, paddingBottom: footerBottomPadding(insets.bottom) }}><View style={{ width: '100%', maxWidth: L.tablet ? L.contentWidth : 588, alignSelf: 'center', gap: 8 }}><View style={[ui.row, { gap: 8, flexWrap: 'wrap' }]}>{(claim.status === 'pending' && own ? ['accept', 'reject'] : claim.status === 'pending' ? ['cancel'] : claim.status === 'accepted' ? (!myConfirmed ? ['confirm', 'cancel'] : ['cancel']) : []).map((value, index) => <TouchableOpacity key={value} style={[index === 0 && value !== 'cancel' ? ui.button : ui.outline, { flex: 1, minWidth: 135 }]} onPress={() => setAction(value)} disabled={busy} accessibilityRole="button"><Text style={{ color: index === 0 && value !== 'cancel' ? 'white' : C.text, fontWeight: '700', textAlign: 'center' }}>{value === 'cancel' && claim.status === 'accepted' ? 'Cancel handover' : labels[value]}</Text></TouchableOpacity>)}</View></View></View>}
  {claim?.status === 'cancelled' && (pendingReopen ? pendingReopen.proposed_by !== user.id : claim.posts?.status === 'active') && <View style={{ borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg, paddingHorizontal: 16, paddingTop: 10, paddingBottom: footerBottomPadding(insets.bottom) }}><View style={{ width: '100%', maxWidth: L.tablet ? L.contentWidth : 588, alignSelf: 'center', gap: 8 }}>
    {pendingReopen ? pendingReopen.proposed_by !== user.id && <View style={[ui.row, { gap: 8, flexWrap: 'wrap' }]}><TouchableOpacity style={[ui.outline, { flex: 1, minWidth: 135 }]} onPress={() => setAction('reopen_decline')} disabled={busy} accessibilityRole="button"><Text style={{ color: C.text, fontWeight: '700' }}>Decline</Text></TouchableOpacity><TouchableOpacity style={[ui.button, { flex: 1, minWidth: 135, opacity: claim.posts?.status === 'active' ? 1 : 0.5 }]} onPress={() => setAction('reopen_accept')} disabled={busy || claim.posts?.status !== 'active'} accessibilityRole="button"><Text style={ui.buttonText}>Accept reopening</Text></TouchableOpacity></View> : <TouchableOpacity style={ui.button} onPress={() => setAction('reopen')} disabled={busy} accessibilityRole="button"><Text style={ui.buttonText}>Request to reopen</Text></TouchableOpacity>}
  </View></View>}
  <ReportContentModal claimId={id} target={reportTarget} onClose={() => setReportTarget(null)} />
  <Modal visible={!!action} transparent animationType="fade" onRequestClose={() => setAction(null)}><View style={{ flex: 1, justifyContent: 'center', padding: 24, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, backgroundColor: '#0008' }}><View style={[ui.card, { padding: 16 }]}><Text style={ui.heading}>{action === 'cancel' && claim?.status === 'accepted' ? 'Cancel handover' : action ? labels[action] : ''}?</Text><Text style={[ui.muted, { marginVertical: 12, lineHeight: 20 }]}>{action ? descriptions[action] : ''}</Text><TouchableOpacity style={ui.button} onPress={transition} disabled={busy}><Text style={ui.buttonText}>{busy ? 'Please wait...' : 'Yes, continue'}</Text></TouchableOpacity><TouchableOpacity style={[ui.outline, { marginTop: 8 }]} onPress={() => setAction(null)} disabled={busy}><Text>Cancel</Text></TouchableOpacity></View></View></Modal>
  </KeyboardAvoidingView>
}
