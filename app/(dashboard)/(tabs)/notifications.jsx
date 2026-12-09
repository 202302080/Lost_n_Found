import { useCallback, useEffect, useRef, useState } from 'react'
import { SectionList, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { C, ui } from '../../../components/AppUI'
import { NotificationListSkeleton } from '../../../components/MotionUI'
import { useNotifications } from '../../../contexts/NotificationsContext'
import { useToast } from '../../../components/Toast'
import { errorMessage } from '../../../lib/errors'
import { notificationContent } from '../../../lib/notificationContent'
import { supabase } from '../../../lib/supabase'
import { useIsAdmin } from '../../../hooks/useIsAdmin'
import { useUser } from '../../../hooks/useUser'
import { useTabletLayout } from '../../../lib/tabletLayout'

const PAGE_SIZE = 30
const DAY = 24 * 60 * 60 * 1000
const ADMIN_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'moderation', label: 'Moderation' },
  { value: 'requests', label: 'Requests' },
]
const MODERATION_KINDS = ['moderation_case_created', 'report_reply', 'report_status_changed', 'content_hidden', 'content_restored', 'account_warned', 'account_restricted', 'account_restriction_lifted', 'bug_report_created', 'bug_report_updated']

function relativeTime(date, now) {
  const timestamp = new Date(date).getTime()
  if (!Number.isFinite(timestamp)) return ''
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000))
  if (seconds < 60) return 'Now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d`
  if (seconds < 2592000) return `${Math.floor(seconds / 604800)}w`
  if (seconds < 31536000) return `${Math.floor(seconds / 2592000)}mo`
  return `${Math.floor(seconds / 31536000)}y`
}
export default function Notifications() {
  const { contentStyle: tabletContent } = useTabletLayout({ maxWidth: 868 })
  const router = useRouter(); const { user } = useUser(); const { refresh, notificationsVersion } = useNotifications(); const toast = useToast(); const { isAdmin } = useIsAdmin()
  const [items, setItems] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(false); const [busy, setBusy] = useState(false); const [adminFilter, setAdminFilter] = useState('all'); const requestId = useRef(0)
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(timer) }, [])
  const load = useCallback(async (next = 0) => {
    if (!user?.id) return
    const request = ++requestId.current; setLoading(true); setError('')
    try {
      const { data, error: err } = await supabase.from('notifications').select('id,claim_id,case_id,bug_report_id,kind,read_at,created_at,claim:post_claims!notifications_claim_id_fkey(poster_id,requester_id,posts(item,type),poster:profiles!post_claims_poster_id_fkey(first_name,last_name),requester:profiles!post_claims_requester_id_fkey(first_name,last_name))').eq('recipient_id', user.id).order('created_at', { ascending: false }).order('id', { ascending: false }).range(next * PAGE_SIZE, (next + 1) * PAGE_SIZE - 1)
      if (err) throw err; if (request !== requestId.current) return
      setItems(previous => next ? [...previous, ...data] : data); setPage(next); setMore(data.length === PAGE_SIZE); refresh()
    } catch (e) { if (request === requestId.current) setError(errorMessage(e, 'Could not load notifications. Please try again.')) }
    finally { if (request === requestId.current) setLoading(false) }
  }, [user?.id, refresh])
  useFocusEffect(useCallback(() => { load(); return () => { requestId.current++ } }, [load, notificationsVersion]))
  async function open(item) {
    if (!item.read_at) {
      const readAt = new Date().toISOString()
      const { error: err } = await supabase.from('notifications').update({ read_at: readAt }).eq('id', item.id).is('read_at', null)
      if (err) { toast(errorMessage(err, 'Could not mark the notification as read.'), 'error'); return }
      setItems(previous => previous.map(entry => entry.id === item.id ? { ...entry, read_at: readAt } : entry)); refresh()
    }
    if (item.kind === 'account_warned') {
      toast('This warning is recorded on your account.')
      return
    }
    if (item.kind === 'moderation_case_created') {
      if (!item.case_id) { toast('This case is no longer available.', 'error'); return }
      router.push({ pathname: '/(dashboard)/admin/case/[id]', params: { id: item.case_id } })
      return
    }
    if (item.kind === 'report_reply' || item.kind === 'report_status_changed') {
      router.push('/(dashboard)/my-reports')
      return
    }
    if (item.kind === 'content_hidden' || item.kind === 'content_restored') {
      router.push(item.claim_id ? '/(dashboard)/my-requests' : '/(dashboard)/my-posts')
      return
    }
    if (item.kind === 'bug_report_created') {
      if (!item.bug_report_id) { toast('This bug report is no longer available.', 'error'); return }
      router.push({ pathname: '/(dashboard)/admin/bugs/[id]', params: { id: item.bug_report_id } })
      return
    }
    if (item.kind === 'bug_report_updated') {
      router.push('/(dashboard)/report-bug')
      return
    }
    if (item.kind === 'account_restricted' || item.kind === 'account_restriction_lifted') {
      router.push('/(dashboard)/profile')
      return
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
  const visibleItems = isAdmin && adminFilter !== 'all'
    ? items.filter(item => adminFilter === 'moderation' ? MODERATION_KINDS.includes(item.kind) : !MODERATION_KINDS.includes(item.kind))
    : items
  const recent = []; const earlier = []
  visibleItems.forEach(item => { const date = new Date(item.created_at).getTime(); (Number.isFinite(date) && now - date < 7 * DAY ? recent : earlier).push(item) })
  const sections = [{ title: 'Recent', data: recent }, { title: 'Earlier', data: earlier }].filter(section => section.data.length)
  return <View style={ui.page}><SectionList sections={sections} stickySectionHeadersEnabled={false} keyExtractor={item => item.id} contentContainerStyle={[ui.content, { paddingTop: 8, flexGrow: 1 }, tabletContent]} refreshing={loading && page === 0} onRefresh={() => load()}
    ListHeaderComponent={<><View style={[ui.tabHeader, { marginBottom: isAdmin ? 12 : 16 }]}><Text accessibilityRole="header" style={[ui.title, { flex: 1 }]}>{isAdmin ? 'Administrator alerts' : 'Notifications'}</Text>{items.some(item => !item.read_at) && <TouchableOpacity disabled={busy} onPress={markAllRead} accessibilityRole="button" style={{ minHeight: 48, justifyContent: 'center' }} hitSlop={8}><Text style={{ color: C.green, fontWeight: '600' }}>Mark all read</Text></TouchableOpacity>}</View>{isAdmin && <View accessibilityRole="tablist" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>{ADMIN_FILTERS.map(option => { const selected = adminFilter === option.value; return <TouchableOpacity key={option.value} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => setAdminFilter(option.value)} style={{ minHeight: 36, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: selected ? C.green : C.line, backgroundColor: selected ? C.green : C.card, justifyContent: 'center' }}><Text style={{ color: selected ? 'white' : C.text, fontWeight: '600', fontSize: 13 }}>{option.label}</Text></TouchableOpacity> })}</View>}{!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity style={ui.outline} onPress={() => load()}><Text>Try again</Text></TouchableOpacity></View>}</>}
    renderSectionHeader={({ section }) => <Text accessibilityRole="header" style={[ui.heading, { fontSize: 15, color: C.muted, marginTop: 12, marginBottom: 6 }]}>{section.title}</Text>}
    renderItem={({ item }) => { const [title, description] = notificationContent(item, user.id); return <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${title}${item.read_at ? '' : ', unread'}. ${description}. ${new Date(item.created_at).toLocaleString()}`} onPress={() => open(item)} style={[ui.row, { paddingVertical: 14, paddingHorizontal: 10, gap: 12, borderRadius: item.read_at ? 0 : 10, borderBottomWidth: 1, borderBottomColor: item.read_at ? C.line : 'transparent', backgroundColor: item.read_at ? 'transparent' : '#eef3e6', marginBottom: item.read_at ? 0 : 4 }]}><Ionicons name={item.kind === 'message_received' ? 'chatbubble-outline' : item.kind === 'moderation_case_created' ? 'shield-checkmark-outline' : item.kind === 'content_hidden' ? 'eye-off-outline' : item.kind === 'content_restored' ? 'eye-outline' : item.kind === 'account_warned' ? 'alert-circle-outline' : item.kind === 'account_restricted' ? 'lock-closed-outline' : item.kind === 'account_restriction_lifted' ? 'lock-open-outline' : item.kind === 'report_reply' || item.kind === 'report_status_changed' ? 'flag-outline' : item.kind === 'bug_report_created' || item.kind === 'bug_report_updated' ? 'bug-outline' : 'notifications-outline'} size={20} color={item.read_at ? C.muted : C.green} /><View style={{ flex: 1, minWidth: 0 }}><Text style={{ color: C.text, fontWeight: item.read_at ? '600' : '700', fontSize: 15 }}>{title}</Text><Text style={[ui.muted, { marginTop: 3, lineHeight: 19 }]}>{description}</Text><Text style={{ color: item.read_at ? C.muted : C.green, fontSize: 12, fontWeight: item.read_at ? '400' : '600', marginTop: 5 }}>{relativeTime(item.created_at, now)}</Text></View>{!item.read_at && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.green }} />}</TouchableOpacity> }}
    ListEmptyComponent={!loading && !error ? <Text style={[ui.muted, { textAlign: 'center', marginTop: 32 }]}>{isAdmin && adminFilter !== 'all' ? `No ${adminFilter === 'moderation' ? 'moderation' : 'request'} alerts yet.` : 'No notifications yet.'}</Text> : null}
    ListFooterComponent={more ? <TouchableOpacity disabled={loading} style={[ui.outline, { marginTop: 8 }]} onPress={() => load(page + 1)}><Text>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : loading && !items.length ? <NotificationListSkeleton /> : null} />
  </View>
}
