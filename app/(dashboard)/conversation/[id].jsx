import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, FlatList, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { KeyboardStickyView, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { C, ui } from '../../../components/AppUI'
import MessageBubble from '../../../components/MessageBubble'
import ReportContentModal from '../../../components/ReportContentModal'
import { useToast } from '../../../components/Toast'
import { PostListSkeleton } from '../../../components/MotionUI'
import { useUser } from '../../../hooks/useUser'
import { useKeyboardOcclusion } from '../../../hooks/useKeyboardOcclusion'
import { useNotifications } from '../../../contexts/NotificationsContext'
import { errorMessage } from '../../../lib/errors'
import { footerBottomPadding } from '../../../lib/safeArea'
import { supabase } from '../../../lib/supabase'
import { useTabletLayout } from '../../../lib/tabletLayout'
import AsyncStorage from '@react-native-async-storage/async-storage'

const PAGE_SIZE = 40
const mergeMessages = (previous, incoming) => [...new Map([...previous, ...incoming].map(message => [message.id, message])).values()].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
const nameOf = person => `${person?.first_name || ''} ${person?.last_name || ''}`.trim() || 'CVSU user'
export default function Conversation() {
  const { id } = useLocalSearchParams(); const router = useRouter(); const insets = useSafeAreaInsets(); const { user } = useUser(); const toast = useToast()
  const { refresh: refreshNotifications } = useNotifications()
  const { keyboardOpen } = useKeyboardOcclusion()
  const { height: keyboardHeight } = useReanimatedKeyboardAnimation()
  const keyboardListSpace = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, -keyboardHeight.value) }))
  const L = useTabletLayout({ maxWidth: 868 })
  const side = L.tablet ? Math.max(L.sidePadding, Math.round((L.width - L.contentWidth) / 2)) : 16
  const [claim, setClaim] = useState(null); const [messages, setMessages] = useState([]); const [body, setBody] = useState(''); const [error, setError] = useState('')
  const [blocked, setBlocked] = useState(false); const [safetyBlocked, setSafetyBlocked] = useState(null); const [blockDialog, setBlockDialog] = useState(false); const [reportTarget, setReportTarget] = useState(null)
  const [showSafety, setShowSafety] = useState(false); const [safetyHelp, setSafetyHelp] = useState(false)
  const [loading, setLoading] = useState(true); const [sending, setSending] = useState(false); const [page, setPage] = useState(0); const [more, setMore] = useState(false)
  const [retryAt, setRetryAt] = useState(0); const [now, setNow] = useState(Date.now())
  const retrySeconds = Math.max(0, Math.ceil((retryAt - now) / 1000))
  const requestId = useRef(0)
  useEffect(() => {
    if (!user?.id || typeof id !== 'string') return
    let active = true; setShowSafety(false)
    AsyncStorage.getItem(`conversation-safety.${user.id}.${id}`).then(value => { if (active) setShowSafety(value !== 'dismissed') }).catch(() => { if (active) setShowSafety(true) })
    return () => { active = false }
  }, [id, user?.id])
  function dismissSafety() { setShowSafety(false); if (user?.id && typeof id === 'string') AsyncStorage.setItem(`conversation-safety.${user.id}.${id}`, 'dismissed').catch(() => {}) }
  const load = useCallback(async (next = 0) => {
    if (typeof id !== 'string') { setError('This conversation is unavailable.'); setLoading(false); return }
    const request = ++requestId.current; setLoading(true); setError('')
    try {
      const messagesQuery = supabase.from('claim_messages').select('id,sender_id,body,created_at,action_kind').eq('claim_id', id).order('created_at', { ascending: false }).order('id', { ascending: false }).range(next * PAGE_SIZE, (next + 1) * PAGE_SIZE - 1)
      const [claimResult, messageResult] = await Promise.all([
        supabase.from('post_claims').select('id,status,poster_id,requester_id,posts(item),poster:profiles!post_claims_poster_id_fkey(first_name,last_name),requester:profiles!post_claims_requester_id_fkey(first_name,last_name)').eq('id', id).maybeSingle(), messagesQuery,
      ])
      if (claimResult.error) throw claimResult.error; if (messageResult.error) throw messageResult.error
      if (!claimResult.data) throw new Error('This conversation is unavailable.')
      const otherId = claimResult.data.poster_id === user?.id ? claimResult.data.requester_id : claimResult.data.poster_id
      const [blockResult, safetyResult] = await Promise.all([supabase.from('user_blocks').select('blocked_id').eq('blocker_id', user.id).eq('blocked_id', otherId).maybeSingle(), supabase.rpc('get_claim_safety_state', { p_claim_id: id })])
      if (blockResult.error) throw blockResult.error
      if (request !== requestId.current) return
      setBlocked(!!blockResult.data)
      setSafetyBlocked(safetyResult.error ? null : !!safetyResult.data)
      setClaim(claimResult.data)
      setMessages(previous => mergeMessages(previous, messageResult.data))
      setPage(next); setMore(messageResult.data.length === PAGE_SIZE)
    } catch (e) { if (request === requestId.current) setError(errorMessage(e, 'Could not load this conversation. Please try again.')) }
    finally { if (request === requestId.current) setLoading(false) }
  }, [id, user?.id])
  // Messages seen here should not stay unread in the Messages tab or the badges.
  const markRead = useCallback(async () => {
    if (!user?.id || typeof id !== 'string') return
    const { error: err } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('recipient_id', user.id).eq('claim_id', id).eq('kind', 'message_received').is('read_at', null)
    if (!err) refreshNotifications()
  }, [id, user?.id, refreshNotifications])
  const refreshLatest = useCallback(async () => {
    if (!user?.id || typeof id !== 'string') return
    const request = requestId.current
    const { data, error: err } = await supabase.from('claim_messages').select('id,sender_id,body,created_at,action_kind').eq('claim_id', id).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(PAGE_SIZE)
    if (request === requestId.current && !err && data) setMessages(previous => mergeMessages(previous, data))
  }, [id, user?.id])
  useFocusEffect(useCallback(() => {
    if (!user?.id || typeof id !== 'string') return
    let active = true
    setMessages([]); setPage(0); setMore(false); load(); markRead()
    const channel = supabase.channel(`claim-messages:${id}:${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'claim_messages', filter: `claim_id=eq.${id}` }, payload => {
        if (active) { setMessages(previous => mergeMessages(previous, [payload.new])); if (payload.new?.sender_id !== user.id) markRead() }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'post_claims', filter: `id=eq.${id}` }, () => { if (active) load() })
      .subscribe(status => { if (active && status === 'SUBSCRIBED') refreshLatest() })
    // Catch missed events after network interruptions, even if Realtime is unavailable.
    const timer = setInterval(() => { if (active && AppState.currentState === 'active') refreshLatest() }, 15000)
    const appState = AppState.addEventListener('change', state => { if (active && state === 'active') { setNow(Date.now()); refreshLatest(); load() } })
    return () => { active = false; requestId.current += 1; clearInterval(timer); appState.remove(); supabase.removeChannel(channel); markRead() }
  }, [id, load, refreshLatest, markRead, user?.id]))
  useEffect(() => {
    if (retryAt <= Date.now()) return
    setNow(Date.now())
    const timer = setInterval(() => { const current = Date.now(); setNow(current); if (current >= retryAt) clearInterval(timer) }, 1000)
    return () => clearInterval(timer)
  }, [retryAt])
  async function send() {
    if (claim?.status !== 'accepted' || !body.trim() || sending || retrySeconds) return
    const draft = body.trim()
    setSending(true); setError('')
    try {
      const { error: err } = await supabase.rpc('send_claim_message', { p_claim_id: id, p_body: draft })
      if (err) throw err
      setBody(current => current.trim() === draft ? '' : current)
      setNow(Date.now()); setRetryAt(Date.now() + 5000)
      await refreshLatest()
    } catch (e) {
      if (e?.message === 'MESSAGE_RATE_LIMIT') {
        const seconds = Math.max(1, Number.parseInt(e.details, 10) || 5)
        setNow(Date.now()); setRetryAt(Date.now() + seconds * 1000)
      } else { const message = errorMessage(e, 'Could not send your message. Please try again.'); setError(message); toast(message, 'error'); if (e?.message === 'Private messages are available only after the request is accepted.') load() }
    } finally { setSending(false) }
  }

  const ownPost = claim?.poster_id === user?.id
  const other = ownPost ? claim?.requester : claim?.poster
  const me = ownPost ? claim?.poster : claim?.requester
  const open = claim?.status === 'accepted'
  async function changeBlock() {
    if (!claim || sending) return
    const otherId = ownPost ? claim.requester_id : claim.poster_id
    setSending(true); setError('')
    try {
      const operation = blocked ? supabase.from('user_blocks').delete().eq('blocker_id', user.id).eq('blocked_id', otherId) : supabase.from('user_blocks').insert({ blocker_id: user.id, blocked_id: otherId })
      const { error: err } = await operation; if (err) throw err
      setBlocked(!blocked); if (!blocked) setSafetyBlocked(true); setBlockDialog(false); toast(blocked ? 'User unblocked.' : 'User blocked.'); await load()
    } catch (e) { const message = errorMessage(e, 'Could not update the block. Please try again.'); setError(message); setBlockDialog(false); toast(message, 'error') }
    finally { setSending(false) }
  }
  return <View style={ui.page}>
      <View style={[ui.row, { paddingHorizontal: side, paddingTop: 14, paddingBottom: 12, gap: 4, borderBottomWidth: 1, borderBottomColor: C.line }]}><TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} onPress={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/messages')}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><View style={{ flex: 1, minWidth: 0, marginLeft: 8 }}><Text style={[ui.heading, { fontSize: 18 }]} numberOfLines={1}>{claim ? nameOf(other) : 'Conversation'}</Text><Text style={[ui.muted, { fontSize: 12 }]} numberOfLines={1}>{claim?.posts?.item || 'Private conversation'}</Text></View><TouchableOpacity onPress={() => setSafetyHelp(true)} accessibilityRole="button" accessibilityLabel="Conversation safety guidance" style={{ width: 44, height: 48, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="help-circle-outline" size={22} color={C.green} /></TouchableOpacity><TouchableOpacity disabled={!claim} onPress={() => setBlockDialog(true)} accessibilityRole="button" accessibilityLabel={blocked ? "Unblock user" : "Block user"} style={{ width: 44, height: 48, alignItems: 'center', justifyContent: 'center' }}><MaterialCommunityIcons name="shield-outline" size={22} color={C.green} /></TouchableOpacity><TouchableOpacity onPress={() => load()} accessibilityRole="button" accessibilityLabel="Refresh conversation" style={{ width: 44, height: 48, alignItems: 'center', justifyContent: 'center' }}><MaterialCommunityIcons name="refresh" size={22} color={C.green} /></TouchableOpacity></View>
      {showSafety && <View style={[ui.row, { backgroundColor: C.sage, marginHorizontal: side, marginTop: 8, paddingLeft: 12, borderRadius: 10, gap: 6 }]}><Text style={{ flex: 1, color: C.green, fontSize: 12, lineHeight: 18 }}>Stay safe: don’t share login codes or send payment to retrieve an item. <Text accessibilityRole="link" onPress={() => setSafetyHelp(true)} style={{ fontWeight: '700' }}>Learn more</Text></Text><TouchableOpacity accessibilityRole="button" accessibilityLabel="Dismiss safety notice" onPress={dismissSafety} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="close" size={20} color={C.green} /></TouchableOpacity></View>}
      {!!error && <View style={{ paddingHorizontal: side }}><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>{!claim && <TouchableOpacity style={ui.outline} onPress={() => load()}><Text>Try again</Text></TouchableOpacity>}</View>}
      {!!retrySeconds && <Text accessibilityLiveRegion="polite" style={[ui.muted, { paddingHorizontal: side, marginTop: 8 }]}>Please wait before sending another message. You can send again in {retrySeconds < 60 ? `${retrySeconds} seconds` : `${Math.ceil(retrySeconds / 60)} minutes`}.</Text>}
      <Animated.View style={[{ flex: 1, minHeight: 0 }, keyboardListSpace]}><FlatList style={{ flex: 1 }} inverted data={messages} keyExtractor={message => message.id} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: side, paddingVertical: 14, flexGrow: messages.length ? undefined : 1 }} renderItem={({ item }) => <MessageBubble message={item} mine={item.sender_id === user?.id} sender={item.sender_id === user?.id ? `You (${nameOf(me)})` : nameOf(other)} onReport={item.sender_id !== user?.id ? () => setReportTarget({ messageId: item.id, text: item.body }) : undefined} />} ListEmptyComponent={loading ? <PostListSkeleton variant="notification" count={2} /> : !error ? <Text style={[ui.muted, { textAlign: 'center', marginTop: 30 }]}>No messages yet.</Text> : null} ListFooterComponent={more ? <TouchableOpacity style={[ui.outline, { marginBottom: 12, alignSelf: 'center', paddingHorizontal: 18 }]} disabled={loading} onPress={() => load(page + 1)} accessibilityRole="button"><Text style={{ color: C.green }}>{loading ? 'Loading...' : 'Load earlier messages'}</Text></TouchableOpacity> : null} /></Animated.View>
      <KeyboardStickyView>{claim && (open && !blocked && safetyBlocked === false ? <View style={{ borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg, paddingHorizontal: 16, paddingTop: 10, paddingBottom: keyboardOpen ? 10 : footerBottomPadding(insets.bottom) }}><View style={[ui.row, { width: '100%', maxWidth: L.tablet ? L.contentWidth : 588, alignSelf: 'center', alignItems: 'flex-end', gap: 8 }]}><TextInput multiline maxLength={1000} value={body} onChangeText={setBody} placeholder="Write a private message" placeholderTextColor={C.muted} accessibilityLabel="Private message" style={[ui.input, { flex: 1, minWidth: 0, minHeight: 48, maxHeight: 110, textAlignVertical: 'center' }]} /><TouchableOpacity style={[ui.button, { width: 52, minWidth: 52, height: 48, paddingHorizontal: 0, opacity: !body.trim() || sending || retrySeconds ? 0.55 : 1 }]} disabled={!body.trim() || sending || !!retrySeconds} onPress={send} accessibilityRole="button" accessibilityLabel={sending ? 'Sending message' : 'Send message'}>{sending ? <ActivityIndicator color="white" /> : <Ionicons name="send" size={21} color="white" />}</TouchableOpacity></View></View> : <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: footerBottomPadding(insets.bottom), borderTopWidth: 1, borderTopColor: C.line }}><Text style={[ui.muted, { textAlign: 'center' }]}>{blocked ? 'You blocked this user. Unblock them to resume messaging.' : claim.status === 'pending' ? 'Private messages are available after the request is accepted.' : !open ? 'This request is closed. The conversation is read-only.' : safetyBlocked ? 'Messaging is unavailable while communication is blocked.' : 'Could not check messaging availability. Refresh to try again.'}</Text>{open && safetyBlocked && <TouchableOpacity accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/request/[id]', params: { id } })} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'center' }}><Text style={{ color: C.green, fontWeight: '700' }}>View request and review options</Text></TouchableOpacity>}</View>)}</KeyboardStickyView>
      <ReportContentModal claimId={id} target={reportTarget} onClose={() => setReportTarget(null)} />
      <Modal visible={safetyHelp} transparent animationType="fade" onRequestClose={() => setSafetyHelp(false)}><View style={{ flex: 1, justifyContent: 'center', padding: 24, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, backgroundColor: '#0008' }}><View style={[ui.card, { padding: 20, maxHeight: '100%' }]}><Text accessibilityRole="header" style={ui.heading}>Stay safe</Text><ScrollView style={{ flexGrow: 0 }}><Text style={[ui.muted, { marginVertical: 14, lineHeight: 21 }]}>Never share passwords, email or login codes, bank details, or full ID numbers. Be cautious of requests for payment. Meet in a safe public place and check a detail not shown publicly. Share the app’s handover code only after receiving the item; it is different from an account verification code. Some offensive words are masked, but this is not a complete safety filter.</Text></ScrollView><TouchableOpacity accessibilityRole="button" onPress={() => setSafetyHelp(false)} style={ui.button}><Text style={ui.buttonText}>Got it</Text></TouchableOpacity></View></View></Modal>
      <Modal visible={blockDialog} transparent animationType="fade" onRequestClose={() => setBlockDialog(false)}><View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#0008' }}><View style={[ui.card, { padding: 18 }]}><Text style={ui.heading}>{blocked ? 'Unblock user?' : 'Block user?'}</Text><Text style={[ui.muted, { marginVertical: 12, lineHeight: 20 }]}>{blocked ? 'Messaging can resume if the other person has not blocked you.' : 'Neither of you can send new messages, make new requests, or complete an active handover while either person is blocked. You can still cancel a handover or request a review.'}</Text><TouchableOpacity style={ui.button} disabled={sending} onPress={changeBlock} accessibilityRole="button"><Text style={ui.buttonText}>{sending ? 'Please wait...' : blocked ? 'Unblock user' : 'Block user'}</Text></TouchableOpacity><TouchableOpacity style={[ui.outline, { marginTop: 8 }]} disabled={sending} onPress={() => setBlockDialog(false)} accessibilityRole="button"><Text>Cancel</Text></TouchableOpacity></View></View></Modal>
  </View>
}
