import { useCallback, useEffect, useRef, useState } from 'react'
import { CREATE_BUTTON_CLEARANCE } from '../../../components/DashboardTabs'
import { AppState, FlatList, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useNetworkState } from 'expo-network'
import { Badge, C, EmptyState, ui } from '../../../components/AppUI'
import { Avatar } from '../../../components/AccountUI'
import { ConversationListSkeleton } from '../../../components/MotionUI'
import { useNotifications } from '../../../contexts/NotificationsContext'
import { useUser } from '../../../hooks/useUser'
import { imageUrl } from '../../../lib/data'
import { errorMessage } from '../../../lib/errors'
import { relativeTime } from '../../../lib/relativeTime'
import { supabase } from '../../../lib/supabase'
import { useTabletLayout } from '../../../lib/tabletLayout'

const PAGE_SIZE = 30
const AVATAR_TTL = 45 * 60 * 1000
const CLOSED_LABEL = { completed: 'Returned', cancelled: 'Closed', rejected: 'Closed' }
const nameOf = row => `${row.other_first_name || ''} ${row.other_last_name || ''}`.trim() || 'CVSU user'
const merge = (previous, incoming) => {
  const byId = new Map(previous.map(row => [row.claim_id, row]))
  for (const row of incoming) byId.set(row.claim_id, row)
  return [...byId.values()].sort((a, b) => b.activity_at.localeCompare(a.activity_at) || b.claim_id.localeCompare(a.claim_id))
}

function ConversationRow({ item, userId, now, onPress }) {
  const name = nameOf(item)
  const unread = item.unread_count > 0
  const closed = CLOSED_LABEL[item.claim_status]
  const mine = item.last_message_sender_id === userId
  const preview = item.last_message_body ? `${mine ? 'You: ' : ''}${item.last_message_body.replace(/\s+/g, ' ')}` : 'No messages yet. Say hello to plan the handover.'
  const time = relativeTime(item.activity_at, now)
  const subject = `${item.post_type === 'lost' ? 'Lost' : 'Found'} · ${item.post_item || 'Post'}`
  const label = `Conversation with ${name} about ${item.post_item || 'a post'}${closed ? `, ${closed.toLowerCase()}` : ''}. ${unread ? `${item.unread_count} unread. ` : ''}${preview}. ${time}`
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} accessibilityHint="Opens the private conversation" onPress={onPress} style={[ui.row, { gap: 12, paddingVertical: 14, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: C.line, minHeight: 76 }]}>
    <Avatar uri={item.avatarUrl} size={48} cacheKey={item.other_avatar_path ? `${userId}:${item.other_avatar_path}` : undefined} />
    <View style={{ flex: 1, minWidth: 0 }}>
      <View style={[ui.row, { gap: 8 }]}>
        <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: 16, fontWeight: unread ? '800' : '600' }}>{name}</Text>
        <Text style={{ color: unread ? C.green : C.muted, fontSize: 12, fontWeight: unread ? '700' : '400' }}>{time}</Text>
      </View>
      <View style={[ui.row, { gap: 8, marginTop: 3 }]}>
        <Text numberOfLines={1} style={{ flexShrink: 1, color: C.muted, fontSize: 13 }}>{subject}</Text>
        {!!closed && <Badge label={closed} tone="grey" />}
      </View>
      <View style={[ui.row, { gap: 8, marginTop: 4 }]}>
        <Text numberOfLines={1} style={{ flex: 1, color: unread ? C.text : C.muted, fontSize: 14, fontWeight: unread ? '600' : '400', fontStyle: item.last_message_body ? 'normal' : 'italic' }}>{preview}</Text>
        {unread && <View style={{ minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center' }}><Text allowFontScaling={false} style={{ color: 'white', fontSize: 11, fontWeight: '700' }}>{item.unread_count > 99 ? '99+' : item.unread_count}</Text></View>}
      </View>
    </View>
  </TouchableOpacity>
}

export default function Messages() {
  const router = useRouter(); const { user } = useUser(); const { notificationsVersion, refresh } = useNotifications()
  const { contentStyle } = useTabletLayout({ maxWidth: 868 })
  const network = useNetworkState()
  const offline = network.isConnected === false || network.isInternetReachable === false
  const [rows, setRows] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState('')
  const [page, setPage] = useState(0); const [more, setMore] = useState(false); const [now, setNow] = useState(Date.now())
  const requestId = useRef(0)
  const avatars = useRef(new Map())
  useEffect(() => { avatars.current = new Map() }, [user?.id])
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(timer) }, [])

  // Signed avatar URLs are reused for 45 minutes so live refreshes do not re-sign every row.
  const withAvatars = useCallback(async data => Promise.all(data.map(async row => {
    const path = row.other_avatar_path
    if (!path) return { ...row, avatarUrl: null }
    const cached = avatars.current.get(path)
    if (cached && Date.now() - cached.at < AVATAR_TTL) return { ...row, avatarUrl: cached.url }
    const url = await imageUrl('avatars', path)
    if (url) avatars.current.set(path, { url, at: Date.now() })
    return { ...row, avatarUrl: url }
  })), [])

  const load = useCallback(async (next = 0) => {
    if (!user?.id) return
    const request = ++requestId.current; setLoading(true); setError('')
    try {
      const { data, error: err } = await supabase.rpc('list_my_conversations', { p_limit: PAGE_SIZE, p_offset: next * PAGE_SIZE })
      if (err) throw err
      const decorated = await withAvatars(data || [])
      if (request !== requestId.current) return
      setRows(previous => next ? merge(previous, decorated) : decorated); setPage(next); setMore((data || []).length === PAGE_SIZE); setNow(Date.now())
    } catch (e) { if (request === requestId.current) setError(errorMessage(e, 'Could not load your conversations. Please try again.')) }
    finally { if (request === requestId.current) setLoading(false) }
  }, [user?.id, withAvatars])

  // Reload on focus and whenever a notification arrives or is read, which
  // covers new messages and conversations opening or closing.
  useFocusEffect(useCallback(() => {
    if (offline) { setLoading(false); setError(rows.length ? 'Offline. Showing previously loaded conversations.' : 'Connect to the internet to load your conversations.'); return }
    load()
    const appState = AppState.addEventListener('change', state => { if (state === 'active') load() })
    return () => { requestId.current++; appState.remove() }
    // rows.length only chooses the offline message, so it is not a dependency.
  }, [load, offline, notificationsVersion]))

  function open(item) {
    if (item.unread_count) setRows(previous => previous.map(row => row.claim_id === item.claim_id ? { ...row, unread_count: 0 } : row))
    router.push({ pathname: '/(dashboard)/conversation/[id]', params: { id: item.claim_id } })
  }

  return <View style={ui.page}><FlatList data={rows} keyExtractor={item => item.claim_id} contentContainerStyle={[ui.content, { paddingTop: 8, paddingBottom: CREATE_BUTTON_CLEARANCE, flexGrow: 1 }, contentStyle]}
    refreshing={loading && page === 0 && rows.length > 0} onRefresh={() => { load(); refresh() }}
    ListHeaderComponent={<>
      <View style={[ui.tabHeader, { marginBottom: 4 }]}><Text accessibilityRole="header" style={[ui.title, { flex: 1 }]}>Messages</Text></View>
      <Text style={[ui.muted, { lineHeight: 20, marginBottom: 12 }]}>A private chat opens when a request is accepted. Closed chats stay here to read.</Text>
      {!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>{!offline && <TouchableOpacity accessibilityRole="button" onPress={() => load()} style={[ui.outline, { marginBottom: 12 }]}><Text style={{ color: C.green, fontWeight: '600' }}>Try again</Text></TouchableOpacity>}</View>}
    </>}
    renderItem={({ item }) => <ConversationRow item={item} userId={user?.id} now={now} onPress={() => open(item)} />}
    ListEmptyComponent={loading ? <ConversationListSkeleton /> : error ? null : <EmptyState icon="chatbubbles-outline" title="No conversations yet" description="When you accept a request on your post, or someone accepts yours, you can message them privately here." actionLabel="View requests" onAction={() => router.push('/(dashboard)/claims')} />}
    ListFooterComponent={more ? <TouchableOpacity accessibilityRole="button" disabled={loading} style={[ui.outline, { marginTop: 12 }]} onPress={() => load(page + 1)}><Text>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : null} />
  </View>
}
