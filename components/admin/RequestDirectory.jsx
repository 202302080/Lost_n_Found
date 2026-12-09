import { useCallback, useEffect, useRef, useState } from 'react'
import { FlatList, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { PageHeader } from '../AccountUI'
import { ClaimStatusBadge, HiddenResponseBadge, ReportCountBadge } from './AdminBadges'
import { C, ui } from '../AppUI'
import { PostListSkeleton } from '../MotionUI'
import { useIsAdmin } from '../../hooks/useIsAdmin'
import { CLAIM_STATUSES, claimStatusLabel, itemTypeLabel } from '../../lib/admin'
import { errorMessage } from '../../lib/errors'
import { useTabletLayout } from '../../lib/tabletLayout'
import { supabase } from '../../lib/supabase'

const PAGE_SIZE = 25
const FLAGS = [
  { value: 'hidden', label: 'Hidden response' },
  { value: 'reported', label: 'Reported' },
]
const RANGES = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
]

function FilterRow({ label, value, onChange, options, allLabel }) {
  return <View style={{ marginBottom: 10 }}><Text style={[ui.muted, { fontSize: 12, fontWeight: '700', marginBottom: 6 }]}>{label}</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
    {[{ value: '', label: allLabel }, ...options].map(option => {
      const selected = value === option.value
      return <TouchableOpacity key={option.value || 'all'} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => onChange(option.value)} style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: selected ? C.green : C.line, backgroundColor: selected ? C.green : C.card, justifyContent: 'center' }}><Text style={{ color: selected ? 'white' : C.text, fontWeight: '700', fontSize: 13 }}>{option.label}</Text></TouchableOpacity>
    })}
  </ScrollView></View>
}

export default function RequestDirectory() {
  const router = useRouter(); const insets = useSafeAreaInsets(); const L = useTabletLayout({ maxWidth: 868 })
  const { isAdmin, loading: adminLoading, error: adminError, refresh: refreshAdmin } = useIsAdmin()
  const [items, setItems] = useState([]); const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(false)
  const [search, setSearch] = useState(''); const [query, setQuery] = useState('')
  const [status, setStatus] = useState(''); const [flag, setFlag] = useState(''); const [days, setDays] = useState('')
  const revision = useRef(0)

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])

  const load = useCallback(async (next = 0) => {
    if (!isAdmin) return
    const request = ++revision.current
    setLoading(true); setError('')
    try {
      const from = days ? new Date(Date.now() - Number(days) * 86400000).toISOString() : null
      const { data, error: err } = await supabase.rpc('admin_list_claims', {
        p_query: query || null,
        p_status: status || null,
        p_hidden: flag === 'hidden' ? true : null,
        p_reported: flag === 'reported' ? true : null,
        p_from: from,
        p_offset: next * PAGE_SIZE,
        p_limit: PAGE_SIZE,
      })
      if (err) throw err
      if (request !== revision.current) return
      const rows = data || []
      setItems(previous => next ? [...previous, ...rows] : rows)
      if (!next) setTotal(rows[0]?.total_count || 0)
      setPage(next); setMore(rows.length === PAGE_SIZE)
    } catch (e) { if (request === revision.current) setError(errorMessage(e, 'Could not load requests. Please try again.')) }
    finally { if (request === revision.current) setLoading(false) }
  }, [isAdmin, query, status, flag, days])

  useFocusEffect(useCallback(() => {
    if (!adminLoading && isAdmin) load(0)
    return () => { revision.current++ }
  }, [adminLoading, isAdmin, load]))

  const goBack = () => router.canGoBack() ? router.back() : router.replace('/(dashboard)/admin')
  const denied = !adminLoading && !isAdmin

  return <View style={ui.page}><FlatList data={denied ? [] : items} keyExtractor={item => item.id} refreshing={loading && page === 0 && items.length > 0} onRefresh={() => load()}
    contentContainerStyle={[ui.content, { paddingBottom: Math.max(insets.bottom, 24), flexGrow: 1 }, L.contentStyle]}
    ListHeaderComponent={<>
      <PageHeader title="Requests" onBack={goBack} />
      <Text style={[ui.muted, { lineHeight: 21, marginBottom: 14 }]}>Search requests across every item, inspect participants and handover state, and moderate hidden opening responses. Private request text stays hidden; only a reported message is visible in its case.</Text>
      <View style={[ui.card, { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 4, marginBottom: 10 }]}>
        <Ionicons name="search-outline" size={20} color={C.muted} />
        <TextInput value={search} onChangeText={setSearch} placeholder="Search item or participant" placeholderTextColor={C.muted} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search requests" style={{ flex: 1, minHeight: 44, color: C.text, fontSize: 15 }} />
        {!!search && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10} onPress={() => setSearch('')}><Ionicons name="close-circle" size={20} color={C.muted} /></TouchableOpacity>}
      </View>
      <FilterRow label="STATUS" value={status} onChange={setStatus} allLabel="All statuses" options={CLAIM_STATUSES.map(value => ({ value, label: claimStatusLabel[value] }))} />
      <FilterRow label="FLAGS" value={flag} onChange={setFlag} allLabel="All requests" options={FLAGS} />
      <FilterRow label="CREATED" value={days} onChange={setDays} allLabel="Any time" options={RANGES} />
      <Text style={[ui.muted, { fontSize: 12, marginTop: 4, marginBottom: 4 }]}>{loading && !items.length ? 'Loading requests...' : `${total} ${total === 1 ? 'request' : 'requests'}`}</Text>
      {!!adminError && <Text style={ui.error} accessibilityLiveRegion="polite">{adminError}</Text>}
      {denied && <View style={[ui.card, { padding: 18, marginTop: 8 }]}><View style={[ui.row, { gap: 10, alignItems: 'flex-start' }]}><Ionicons name="shield-checkmark-outline" size={24} color={C.green} /><View style={{ flex: 1 }}><Text style={ui.heading}>Administrator access required</Text><Text style={[ui.muted, { lineHeight: 21, marginTop: 6 }]}>This account is not on the administrator list. Ask a project owner to add it with the Supabase SQL editor.</Text></View></View><TouchableOpacity accessibilityRole="button" onPress={refreshAdmin} style={[ui.outline, { marginTop: 14 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Check again</Text></TouchableOpacity></View>}
      {!!error && !denied && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" style={[ui.outline, { marginBottom: 12 }]} onPress={() => load()}><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>}
    </>}
    renderItem={({ item }) => <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Request for ${item.post_item}, ${item.status}${item.details_hidden_at ? ', initial response hidden' : ''}`} onPress={() => router.push({ pathname: '/(dashboard)/admin/requests/[id]', params: { id: item.id } })} style={[ui.card, { padding: 15 }]}>
      <View style={[ui.row, { gap: 6, flexWrap: 'wrap', marginBottom: 8 }]}><ClaimStatusBadge status={item.status} /><HiddenResponseBadge hidden={!!item.details_hidden_at} /><ReportCountBadge count={item.report_count} /></View>
      <Text style={[ui.heading, { fontSize: 17 }]} numberOfLines={2}>{item.post_item}</Text>
      <Text style={[ui.muted, { fontSize: 12, marginTop: 4, textTransform: 'capitalize' }]}>{itemTypeLabel[item.post_type] || item.post_type} item</Text>
      <Text style={[ui.muted, { fontSize: 12, marginTop: 8 }]} numberOfLines={2}>Poster {item.poster_name} · Requester {item.requester_name}</Text>
      <View style={[ui.row, { justifyContent: 'space-between', gap: 10, marginTop: 6 }]}><Text style={[ui.muted, { fontSize: 12, flex: 1 }]} numberOfLines={1}>{item.message_count} {item.message_count === 1 ? 'message' : 'messages'} · {item.report_count} {item.report_count === 1 ? 'report' : 'reports'}</Text><Text style={[ui.muted, { fontSize: 12 }]}>{new Date(item.created_at).toLocaleDateString()}</Text></View>
    </TouchableOpacity>}
    ListEmptyComponent={denied ? null : loading ? <PostListSkeleton variant="request" count={3} /> : !error ? <View style={{ alignItems: 'center', paddingHorizontal: 20, paddingVertical: 40 }}><View style={{ width: 54, height: 54, borderRadius: 14, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="swap-horizontal-outline" size={27} color={C.green} /></View><Text style={[ui.heading, { fontSize: 18, marginTop: 16, textAlign: 'center' }]}>No requests in this view</Text><Text style={[ui.muted, { marginTop: 8, lineHeight: 21, textAlign: 'center' }]}>Try another search or filter.</Text></View> : null}
    ListFooterComponent={more && !denied ? <TouchableOpacity accessibilityRole="button" disabled={loading} style={[ui.outline, { marginTop: 4 }]} onPress={() => load(page + 1)}><Text style={{ color: C.green, fontWeight: '700' }}>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : null} />
  </View>
}
