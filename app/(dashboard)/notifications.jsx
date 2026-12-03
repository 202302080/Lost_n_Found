import { useCallback, useRef, useState } from 'react'
import { FlatList, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { C, ui } from '../../components/AppUI'
import { PostListSkeleton } from '../../components/MotionUI'
import { useNotifications } from '../../contexts/NotificationsContext'
import { useToast } from '../../components/Toast'
import { errorMessage } from '../../lib/errors'
import { supabase } from '../../lib/supabase'
import { useUser } from '../../hooks/useUser'
import { useTabletLayout } from '../../lib/tabletLayout'

const PAGE_SIZE = 30
const messages = {
  request_created: ['New request', 'Someone responded to your post.'],
  request_accepted: ['Request accepted', 'Your request was accepted.'],
  request_declined: ['Request declined', 'Your request was declined.'],
  request_cancelled: ['Request cancelled', 'A request or handover was cancelled.'],
  handover_confirmed: ['Handover confirmed', 'The other person confirmed the handover.'],
  handover_completed: ['Item returned', 'Both participants confirmed the handover.'],
  message_received: ['New private message', 'You have a new message in a request.'],
}
export default function Notifications() {
  const { contentStyle: tabletContent } = useTabletLayout({ maxWidth: 868 })
  const router = useRouter(); const { user } = useUser(); const { refresh } = useNotifications(); const toast = useToast()
  const [items, setItems] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(false); const [busy, setBusy] = useState(false); const requestId = useRef(0)
  const load = useCallback(async (next = 0) => {
    if (!user?.id) return
    const request = ++requestId.current; setLoading(true); setError('')
    try {
      const { data, error: err } = await supabase.from('notifications').select('id,claim_id,kind,read_at,created_at').eq('recipient_id', user.id).order('created_at', { ascending: false }).order('id', { ascending: false }).range(next * PAGE_SIZE, (next + 1) * PAGE_SIZE - 1)
      if (err) throw err; if (request !== requestId.current) return
      setItems(previous => next ? [...previous, ...data] : data); setPage(next); setMore(data.length === PAGE_SIZE); refresh()
    } catch (e) { if (request === requestId.current) setError(errorMessage(e, 'Could not load notifications. Please try again.')) }
    finally { if (request === requestId.current) setLoading(false) }
  }, [user?.id, refresh])
  useFocusEffect(useCallback(() => { load(); return () => { requestId.current++ } }, [load]))
  async function open(item) {
    if (!item.read_at) {
      const readAt = new Date().toISOString()
      const { error: err } = await supabase.from('notifications').update({ read_at: readAt }).eq('id', item.id).is('read_at', null)
      if (err) { toast(errorMessage(err, 'Could not mark the notification as read.'), 'error'); return }
      setItems(previous => previous.map(entry => entry.id === item.id ? { ...entry, read_at: readAt } : entry)); refresh()
    }
    if (!item.claim_id) { toast('This request is no longer available.', 'error'); return }
    router.push({ pathname: item.kind === 'message_received' ? '/(dashboard)/conversation/[id]' : '/(dashboard)/request/[id]', params: { id: item.claim_id } })
  }
  async function markAllRead() {
    if (busy) return
    setBusy(true)
    try { const readAt = new Date().toISOString(); const { error: err } = await supabase.from('notifications').update({ read_at: readAt }).eq('recipient_id', user.id).is('read_at', null); if (err) throw err; setItems(previous => previous.map(item => item.read_at ? item : { ...item, read_at: readAt })); refresh() }
    catch (e) { toast(errorMessage(e, 'Could not mark notifications as read.'), 'error') } finally { setBusy(false) }
  }
  return <View style={ui.page}><FlatList data={items} keyExtractor={item => item.id} contentContainerStyle={[ui.content, { paddingTop: 14, flexGrow: 1 }, tabletContent]} refreshing={loading && page === 0} onRefresh={() => load()}
    ListHeaderComponent={<><View style={[ui.row, { gap: 12, marginBottom: 20 }]}><TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/feed')} accessibilityRole="button" accessibilityLabel="Back" hitSlop={10}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text style={[ui.heading, { flex: 1 }]}>Notifications</Text>{items.some(item => !item.read_at) && <TouchableOpacity disabled={busy} onPress={markAllRead} accessibilityRole="button" hitSlop={8}><Text style={{ color: C.green, fontWeight: '700' }}>Mark all read</Text></TouchableOpacity>}</View>{!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity style={ui.outline} onPress={() => load()}><Text>Try again</Text></TouchableOpacity></View>}</>}
    renderItem={({ item }) => { const [title, description] = messages[item.kind] || ['Request update', 'Open to view this update.']; return <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${title}${item.read_at ? '' : ', unread'}`} onPress={() => open(item)} style={[ui.card, ui.row, { padding: 14, gap: 12, backgroundColor: item.read_at ? C.card : C.sage }]}><View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={item.kind === 'message_received' ? 'chatbubble-outline' : 'notifications-outline'} size={20} color={C.green} /></View><View style={{ flex: 1 }}><Text style={{ color: C.text, fontWeight: '700', fontSize: 15 }}>{title}</Text><Text style={[ui.muted, { marginTop: 4, lineHeight: 19 }]}>{description}</Text><Text style={[ui.muted, { fontSize: 12, marginTop: 6 }]}>{new Date(item.created_at).toLocaleString()}</Text></View>{!item.read_at && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.green }} />}</TouchableOpacity> }}
    ListEmptyComponent={!loading && !error ? <Text style={[ui.muted, { textAlign: 'center', marginTop: 32 }]}>No notifications yet.</Text> : null}
    ListFooterComponent={more ? <TouchableOpacity disabled={loading} style={[ui.outline, { marginTop: 8 }]} onPress={() => load(page + 1)}><Text>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : loading && !items.length ? <PostListSkeleton variant="notification" /> : null} />
  </View>
}
