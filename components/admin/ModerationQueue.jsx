import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, FlatList, ScrollView, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { PageHeader } from '../AccountUI'
import { CasePriorityBadge, CaseSourceBadge, CaseStatusBadge } from './AdminBadges'
import { C, ui } from '../AppUI'
import { PostListSkeleton } from '../MotionUI'
import { useIsAdmin } from '../../hooks/useIsAdmin'
import { CASE_SOURCES, CASE_STATUSES, caseSourceLabel, caseStatusLabel } from '../../lib/admin'
import { REPORT_CATEGORIES, reportCategoryLabel } from '../../lib/reportCategories'
import { errorMessage } from '../../lib/errors'
import { useTabletLayout } from '../../lib/tabletLayout'
import { supabase } from '../../lib/supabase'
import { useUser } from '../../hooks/useUser'
import { useNetworkState } from 'expo-network'
import { clearListCache, getAdminRevision, getListCache, putListCache } from '../../lib/listCache'

const PAGE_SIZE = 30

function FilterRow({ label, value, onChange, options, allLabel }) {
  return <View style={{ marginBottom: 10 }}><Text style={[ui.muted, { fontSize: 12, fontWeight: '700', marginBottom: 6 }]}>{label}</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
    {[{ value: '', label: allLabel }, ...options].map(option => {
      const selected = value === option.value
      return <TouchableOpacity key={option.value || 'all'} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => onChange(option.value)} style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: selected ? C.green : C.line, backgroundColor: selected ? C.green : C.card, justifyContent: 'center' }}><Text style={{ color: selected ? 'white' : C.text, fontWeight: '700', fontSize: 13 }}>{option.label}</Text></TouchableOpacity>
    })}
  </ScrollView></View>
}

export default function ModerationQueue({ mode = 'full' }) {
  const compact = mode === 'tab'
  const router = useRouter(); const insets = useSafeAreaInsets(); const L = useTabletLayout({ maxWidth: 868 })
  const { isAdmin, loading: adminLoading, error: adminError, refresh: refreshAdmin } = useIsAdmin()
  const { user } = useUser()
  const network = useNetworkState(); const offline = network.isConnected === false || network.isInternetReachable === false
  const [resumeCount, setResumeCount] = useState(0)
  useEffect(() => { const sub = AppState.addEventListener('change', state => { if (state === 'active') setResumeCount(value => value + 1) }); return () => sub.remove() }, [])
  const [items, setItems] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(false)
  const [status, setStatus] = useState(''); const [source, setSource] = useState(''); const [category, setCategory] = useState('')
  const revision = useRef(0)
  const cacheRevision = useRef(null); const rowsRef = useRef([])
  const cacheKey = JSON.stringify(['admin-queue', status, source, category])
  const load = useCallback(async (next = 0, currentRevision = null) => {
    if (!isAdmin) return
    const request = ++revision.current
    setLoading(true); setError('')
    try {
      if (next && cacheRevision.current) { const current = await getAdminRevision(); if (request !== revision.current) return; if (current !== cacheRevision.current) { await load(0, current); return } }
      if (!next && !currentRevision) { try { currentRevision = await getAdminRevision() } catch (_) { currentRevision = null } }
      if (request !== revision.current) return
      const { data, error: err } = await supabase.rpc('admin_list_cases_by_category', {
        p_status: status || null, p_source: source || null, p_priority: null,
        p_offset: next * PAGE_SIZE, p_limit: PAGE_SIZE, p_category: category || null,
      })
      if (err) throw err
      if (request !== revision.current) return
      if (next && cacheRevision.current) { const current = await getAdminRevision(); if (request !== revision.current) return; if (current !== cacheRevision.current) { await load(0, current); return } }
      if (!next) cacheRevision.current = currentRevision
      const rows = next ? [...rowsRef.current, ...(data || [])] : (data || [])
      rowsRef.current = rows; setItems(rows)
      if (cacheRevision.current) putListCache(user?.id, cacheKey, { rows, page: next, more: (data || []).length === PAGE_SIZE, revision: cacheRevision.current })
      setPage(next); setMore((data || []).length === PAGE_SIZE)
    } catch (e) { if (request === revision.current) { if (e?.message?.includes('Admin access required')) { clearListCache(user?.id); rowsRef.current = []; setItems([]) } setError(errorMessage(e, 'Could not load the moderation queue. Please try again.')) } }
    finally { if (request === revision.current) setLoading(false) }
  }, [isAdmin, status, source, category, cacheKey, user?.id])
  useFocusEffect(useCallback(() => {
    let active = true
    rowsRef.current = []; setItems([]); setMore(false)
    if (!adminLoading && isAdmin) {
      setLoading(true); setError('')
      if (offline) { setLoading(false); setError('Connect to the internet to verify administrator access.') }
      else (async () => {
        try {
          const current = await getAdminRevision()
          if (!active) return
          const cached = getListCache(user?.id, cacheKey)
          if (cached?.revision === current) { rowsRef.current = cached.rows; cacheRevision.current = current; setItems(cached.rows); setPage(cached.page); setMore(cached.more); setLoading(false); return }
          await load(0, current)
        } catch (err) {
          if (!active) return
          if (err?.code === 'PGRST202') { await load(0); return }
          clearListCache(user?.id); setLoading(false); setError('Could not verify administrator access. Please try again.')
        }
      })()
    }
    return () => { active = false; revision.current++ }
  }, [adminLoading, isAdmin, load, cacheKey, user?.id, offline, resumeCount]))
  const goBack = () => router.canGoBack() ? router.back() : router.replace('/(dashboard)/admin')
  const denied = !adminLoading && !isAdmin

  return <View style={ui.page}><FlatList data={denied ? [] : items} keyExtractor={item => item.id} refreshing={loading && page === 0 && items.length > 0} onRefresh={() => load()}
    contentContainerStyle={[ui.content, { paddingTop: compact ? 18 : 0, paddingBottom: Math.max(insets.bottom, 24), flexGrow: 1 }, L.contentStyle]}
    ListHeaderComponent={<>
      {compact ? <View style={{ marginBottom: 10 }}><Text accessibilityRole="header" style={[ui.title, { fontSize: 24 }]}>Moderation</Text><Text style={[ui.muted, { lineHeight: 21, marginTop: 6, marginBottom: 16 }]}>Review post reports, response reports and handover review requests. Only administrators can open this queue.</Text></View> : <>
        <PageHeader title="Moderation" onBack={goBack} />
        <Text style={[ui.muted, { lineHeight: 21, marginBottom: 16 }]}>Review post reports, response reports and handover review requests. Only administrators can open this queue.</Text>
      </>}
      <FilterRow label="STATUS" value={status} onChange={setStatus} allLabel="All statuses" options={CASE_STATUSES.map(value => ({ value, label: caseStatusLabel[value] }))} />
      <FilterRow label="SOURCE" value={source} onChange={setSource} allLabel="All sources" options={CASE_SOURCES.map(value => ({ value, label: caseSourceLabel[value] }))} />
      <FilterRow label="CATEGORY" value={category} onChange={setCategory} allLabel="All categories" options={[...REPORT_CATEGORIES, { value: 'unspecified', label: 'Not specified' }]} />
      {!!adminError && <Text style={ui.error} accessibilityLiveRegion="polite">{adminError}</Text>}
      {denied && <View style={[ui.card, { padding: 18, marginTop: 8 }]}><View style={[ui.row, { gap: 10, alignItems: 'flex-start' }]}><Ionicons name="shield-checkmark-outline" size={24} color={C.green} /><View style={{ flex: 1 }}><Text style={ui.heading}>Administrator access required</Text><Text style={[ui.muted, { lineHeight: 21, marginTop: 6 }]}>This account is not on the administrator list. Ask a project owner to add it with the Supabase SQL editor.</Text></View></View><TouchableOpacity accessibilityRole="button" onPress={refreshAdmin} style={[ui.outline, { marginTop: 14 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Check again</Text></TouchableOpacity></View>}
      {!!error && !denied && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" style={[ui.outline, { marginBottom: 12 }]} onPress={() => load()}><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>}
    </>}
    renderItem={({ item }) => <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${caseSourceLabel[item.source_kind] || 'Case'}: ${item.subject || 'Moderation case'}, ${caseStatusLabel[item.status] || item.status}`} onPress={() => router.push({ pathname: '/(dashboard)/admin/case/[id]', params: { id: item.id } })} style={[ui.card, { padding: 15 }]}>
      <View style={[ui.row, { gap: 8, flexWrap: 'wrap', marginBottom: 10 }]}><CaseStatusBadge status={item.status} /><CasePriorityBadge priority={item.priority} status={item.status} /><CaseSourceBadge source={item.source_kind} /></View>
      <Text style={[ui.heading, { fontSize: 17 }]} numberOfLines={2}>{item.subject || 'Moderation case'}</Text>
      {!!item.category && <Text style={[ui.muted, { marginTop: 6 }]}>Category: {reportCategoryLabel(item.category)}</Text>}
      {!!item.reason && <Text style={{ color: C.text, fontSize: 14, lineHeight: 20, marginTop: 6 }} numberOfLines={2}><Text style={{ color: C.muted, fontWeight: '600' }}>Reason: </Text>{item.reason}</Text>}
      <View style={[ui.row, { justifyContent: 'space-between', gap: 10, marginTop: 12 }]}><Text style={[ui.muted, { fontSize: 12, flex: 1 }]} numberOfLines={1}>Reported by {item.reporter_name || 'CVSU user'}</Text><Text style={[ui.muted, { fontSize: 12 }]}>{new Date(item.created_at).toLocaleDateString()}</Text></View>
    </TouchableOpacity>}
    ListEmptyComponent={denied ? null : loading ? <PostListSkeleton variant="request" count={2} /> : !error ? <View style={{ alignItems: 'center', paddingHorizontal: 20, paddingVertical: 40 }}><View style={{ width: 54, height: 54, borderRadius: 14, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="shield-checkmark-outline" size={27} color={C.green} /></View><Text style={[ui.heading, { fontSize: 18, marginTop: 16, textAlign: 'center' }]}>No cases in this view</Text><Text style={[ui.muted, { marginTop: 8, lineHeight: 21, textAlign: 'center' }]}>Try another status or source, or wait for a new report to arrive.</Text></View> : null}
    ListFooterComponent={more && !denied ? <TouchableOpacity accessibilityRole="button" disabled={loading} style={[ui.outline, { marginTop: 4 }]} onPress={() => load(page + 1)}><Text style={{ color: C.green, fontWeight: '700' }}>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : null} />
  </View>
}
