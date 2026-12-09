import { errorMessage } from '../../../lib/errors'
import { CREATE_BUTTON_CLEARANCE } from '../../../components/DashboardTabs'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, FlatList, Keyboard, Pressable, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import SheetFormScrollView from '../../../components/SheetFormScrollView'
import { RequestListSkeleton } from '../../../components/MotionUI'
import MapSheet from '../../../components/MapSheet'
import FilterDateField from '../../../components/FilterDateField'
import { postDateBound } from '../../../lib/postDateFilter'
import PostTypeFilter from '../../../components/PostTypeFilter'
import { Badge, C, ui } from '../../../components/AppUI'
import ModerationQueue from '../../../components/admin/ModerationQueue'
import { useIsAdmin } from '../../../hooks/useIsAdmin'
import { useUser } from '../../../hooks/useUser'
import { supabase } from '../../../lib/supabase'
import { useTabletLayout } from '../../../lib/tabletLayout'
import { useNetworkState } from 'expo-network'
import { clearListCache, getListCache, getListRevision, putListCache } from '../../../lib/listCache'

const PAGE_SIZE = 100
const nameOf = p => `${p?.first_name || ''} ${p?.last_name || ''}`.trim() || 'CVSU user'
const statuses = [['all', 'All statuses'], ['pending', 'Pending'], ['accepted', 'Accepted'], ['completed', 'Returned'], ['rejected', 'Declined'], ['cancelled', 'Cancelled']]

export function Claims({ onBack, postSpecific = false, archived = false }) {
  const router = useRouter(); const { postId, postTitle, archive } = useLocalSearchParams(); const isArchive = archived || archive === '1'; const selectedPostId = postSpecific && typeof postId === 'string' ? postId : null; const { user } = useUser()
  const network = useNetworkState()
  const offline = network.isConnected === false || network.isInternetReachable === false
  const [resumeCount, setResumeCount] = useState(0)
  useEffect(() => { const sub = AppState.addEventListener('change', state => { if (state === 'active') setResumeCount(value => value + 1) }); return () => sub.remove() }, [])
  // Tablets: wider page with request cards two to a row; phones keep the list.
  const { columns, gap, cellWidth, contentStyle } = useTabletLayout({ maxColumns: 2 })
  const cell = node => columns > 1 ? <View style={{ width: cellWidth }}>{node}</View> : node
  const availableStatuses = statuses.filter(([value]) => value === 'all' || (isArchive ? ['completed', 'rejected', 'cancelled'] : ['pending', 'accepted']).includes(value))
  const [claims, setClaims] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(false)
  const [search, setSearch] = useState(''); const [queryText, setQueryText] = useState(''); const [status, setStatus] = useState('all'); const [filterOpen, setFilterOpen] = useState(false)
  const [type, setType] = useState('all'); const [draftType, setDraftType] = useState('all'); const [draftStatus, setDraftStatus] = useState('all')
  useEffect(() => { setStatus('all'); setDraftStatus('all') }, [isArchive])
  const emptyRange = { startDate: '', startTime: '', endDate: '', endTime: '' }
  const [dateRange, setDateRange] = useState({ ...emptyRange, from: null, before: null }); const [draftRange, setDraftRange] = useState(emptyRange); const [dateError, setDateError] = useState('')
  function openFilters() { Keyboard.dismiss(); setDraftType(type); setDraftStatus(status); setDraftRange(dateRange); setDateError(''); setFilterOpen(true) }
  const requestId = useRef(0)
  const rowsRef = useRef([])
  const cacheRevision = useRef(null)
  const cacheKey = JSON.stringify(['claims', selectedPostId, postSpecific, isArchive, status, type, queryText, dateRange.from, dateRange.before])
  useEffect(() => { const timer = setTimeout(() => setQueryText(search.trim()), 350); return () => clearTimeout(timer) }, [search])
  const load = useCallback(async (next = 0, revision = null) => {
    const request = ++requestId.current; setLoading(true); setError('')
    try {
      if (postSpecific && !selectedPostId) throw new Error('This post is unavailable.')
      if (next && cacheRevision.current) { const currentRevision = await getListRevision(); if (request !== requestId.current) return; if (currentRevision !== cacheRevision.current) { await load(0, currentRevision); return } }
      if (!next && !revision) { try { revision = await getListRevision() } catch (_) { revision = null } }
      if (request !== requestId.current) return
      let query = supabase.from('post_claims').select('*,posts!inner(id,item,type,status),poster:profiles!post_claims_poster_id_fkey(first_name,last_name),requester:profiles!post_claims_requester_id_fkey(first_name,last_name)').order('created_at', { ascending: false }).order('id', { ascending: false }).range(next * PAGE_SIZE, (next + 1) * PAGE_SIZE - 1)
      if (selectedPostId) query = query.eq('post_id', selectedPostId)
      query = query.in('status', isArchive ? ['completed', 'rejected', 'cancelled'] : ['pending', 'accepted'])
      if (status !== 'all') query = query.eq('status', status)
      if (!postSpecific && type !== 'all') query = query.eq('posts.type', type)
      if (dateRange.from) query = query.gte('created_at', dateRange.from)
      if (dateRange.before) query = query.lt('created_at', dateRange.before)
      if (queryText) query = query.ilike(postSpecific ? 'details' : 'posts.item', `%${queryText.replace(/[%_\\]/g, '\\$&')}%`)
      const { data, error: err } = await query
      if (err) throw err
      if (request !== requestId.current) return
      if (next && cacheRevision.current) { const currentRevision = await getListRevision(); if (request !== requestId.current) return; if (currentRevision !== cacheRevision.current) { await load(0, currentRevision); return } }
      if (!next) cacheRevision.current = revision
      const combined = next ? [...rowsRef.current, ...data] : data
      rowsRef.current = combined; setClaims(combined); setPage(next); setMore(data.length === PAGE_SIZE)
      if (cacheRevision.current) putListCache(user?.id, cacheKey, { rows: combined, page: next, more: data.length === PAGE_SIZE, revision: cacheRevision.current })
    } catch (e) { if (request === requestId.current) setError(errorMessage(e, 'Could not load requests. Please try again.')) } finally { if (request === requestId.current) setLoading(false) }
  }, [selectedPostId, postSpecific, isArchive, status, type, queryText, dateRange.from, dateRange.before, cacheKey, user?.id])
  useFocusEffect(useCallback(() => {
    let active = true
    const cached = getListCache(user?.id, cacheKey)
    if (cached) { rowsRef.current = cached.rows; setClaims(cached.rows); setPage(cached.page); setMore(cached.more); setLoading(false); cacheRevision.current = cached.revision }
    else { rowsRef.current = []; setClaims([]); setPage(0); setMore(false); setLoading(true) }
    if (offline) { if (cached) setError('Offline. Showing previously loaded requests.'); else { setLoading(false); setError('Connect to the internet to load requests.') } return () => { active = false; requestId.current++ } }
    ;(async () => {
      try {
        const revision = await getListRevision()
        if (!active) return
        if (cached && cached.revision === revision) { setError(''); return }
        await load(0, revision)
      } catch (err) { if (active) { if (err?.message?.includes('Account access is unavailable')) { clearListCache(user?.id); rowsRef.current = []; setClaims([]); setLoading(false); setError('Account access is unavailable. Please reconnect or sign in again.') } else if (cached) setError('Could not check for updates. Showing previously loaded requests.'); else load(0) } }
    })()
    return () => { active = false; requestId.current++ }
  }, [load, cacheKey, user?.id, offline, resumeCount]))
  const groups = claims.reduce((result, claim) => {
    let group = result.find(item => item.id === claim.post_id)
    if (!group) { group = { id: claim.post_id, title: claim.posts?.item || 'Post', type: claim.posts?.type, statuses: [] }; result.push(group) }
    if (!group.statuses.includes(claim.status)) group.statuses.push(claim.status)
    return result
  }, [])
  const display = postSpecific ? claims : groups
  const hasFilter = !!search.trim() || status !== 'all' || (!postSpecific && type !== 'all') || !!(dateRange.from || dateRange.before)
  return <View style={ui.page}><KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" automaticOffset><FlatList key={`claims-${columns}`} numColumns={columns} columnWrapperStyle={columns > 1 ? { gap } : undefined} data={display} keyExtractor={item => item.id} contentContainerStyle={[ui.content, { paddingTop: postSpecific || isArchive || onBack ? 18 : 8, paddingBottom: CREATE_BUTTON_CLEARANCE, flexGrow: 1 }, contentStyle]} refreshing={loading && page === 0} onRefresh={() => load()} keyboardShouldPersistTaps="handled"
    ListHeaderComponent={<><View style={[ui.row, !postSpecific && !isArchive && !onBack && ui.tabHeader, { gap: 12, marginBottom: 16 }]}>{(postSpecific || isArchive || onBack) && <TouchableOpacity onPress={onBack || (() => router.canGoBack() ? router.back() : router.replace(postSpecific ? '/(dashboard)/claims' : '/(dashboard)/profile'))} accessibilityRole="button" accessibilityLabel="Back" hitSlop={10}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity>}<Text accessibilityRole="header" style={[ui.title, { flex: 1, fontSize: postSpecific || isArchive ? 20 : 24 }]}>{postSpecific ? (isArchive ? 'Archived requests' : 'Post requests') : (isArchive ? 'Request archive' : 'Requests & handovers')}</Text>{!isArchive && <Pressable accessibilityRole="button" accessibilityLabel="View request archive" onPress={() => postSpecific ? router.push({ pathname: '/(dashboard)/post-requests', params: { postId: selectedPostId, postTitle: typeof postTitle === 'string' ? postTitle : '', archive: '1' } }) : router.push('/(dashboard)/request-archive')} android_ripple={{ color: '#20573324', borderless: false }} style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? '#20573314' : 'transparent' })}><MaterialCommunityIcons name="archive-outline" size={24} color={C.green} /></Pressable>}</View>
      {postSpecific && <Text style={[ui.muted, { lineHeight: 20, marginBottom: 14 }]}>Requests for {typeof postTitle === 'string' && postTitle ? postTitle : (claims[0]?.posts?.item || 'this post')}.</Text>}
      <View style={[ui.row, { gap: 10, marginBottom: 12 }]}><View style={[ui.row, ui.input, { flex: 1, minWidth: 0, backgroundColor: C.card, borderColor: C.line, borderRadius: 12 }]}><Ionicons name="search" size={19} color={C.muted} /><TextInput value={search} onChangeText={setSearch} placeholder={postSpecific ? 'Search responses' : 'Search posts'} placeholderTextColor={C.muted} accessibilityLabel={postSpecific ? 'Search request responses' : 'Search posts with requests'} style={{ flex: 1, minWidth: 0, marginLeft: 10, padding: 0, color: C.text, fontSize: 15 }} /></View><TouchableOpacity accessibilityRole="button" accessibilityLabel={`Filter requests: ${statuses.find(item => item[0] === status)?.[1]}`} onPress={openFilters} style={[ui.input, { width: 48, height: 48, padding: 0, borderRadius: 12, borderColor: status === 'all' && !dateRange.from && !dateRange.before ? C.line : C.green, backgroundColor: status === 'all' && !dateRange.from && !dateRange.before ? C.card : C.sage, alignItems: 'center', justifyContent: 'center' }]}><MaterialCommunityIcons name="tune-variant" size={21} color={status === 'all' && !dateRange.from && !dateRange.before ? C.text : C.green} /></TouchableOpacity></View>
      {!postSpecific && <PostTypeFilter value={type} onChange={setType} style={{ marginBottom: 14 }} />}
      {status !== 'all' && <Text style={[ui.muted, { marginBottom: 12 }]}>Status: {statuses.find(item => item[0] === status)?.[1]}</Text>}
      {!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" onPress={() => load()} style={[ui.outline, { marginBottom: 12 }]}><Text style={{ color: C.green, fontWeight: '600' }}>Try again</Text></TouchableOpacity></View>}</>}
    renderItem={({ item }) => cell(postSpecific ? (() => { const own = item.poster_id === user.id; const other = own ? item.requester : item.poster; return <TouchableOpacity accessibilityRole="button" accessibilityLabel={`View request ${own ? 'from' : 'to'} ${nameOf(other)}, ${item.status === 'completed' ? 'returned' : item.status === 'rejected' ? 'declined' : item.status}`} onPress={() => router.push({ pathname: '/(dashboard)/request/[id]', params: { id: item.id } })} style={columns > 1 ? [ui.card, { padding: 14 }] : { paddingVertical: 14, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: C.line }}><View style={[ui.row, { justifyContent: 'space-between', gap: 10 }]}><Text style={[ui.heading, { fontSize: 16, flex: 1 }]}>{own ? 'Request from' : 'Request to'} {nameOf(other)}</Text><Ionicons name="chevron-forward" size={19} color={C.muted} /></View><View style={{ marginTop: 6 }}><Badge label={item.status === 'completed' ? 'Returned' : item.status === 'rejected' ? 'Declined' : item.status} tone={item.status === 'pending' ? 'orange' : item.status === 'accepted' ? 'green' : 'grey'} /></View><Text numberOfLines={2} style={{ color: C.text, marginTop: 6, lineHeight: 20 }}>{item.details}</Text><Text style={[ui.muted, { fontSize: 12, marginTop: 6 }]}>{new Date(item.created_at).toLocaleString()}</Text></TouchableOpacity> })() : <TouchableOpacity accessibilityRole="button" accessibilityLabel={`View requests for ${item.title}${!isArchive ? `, ${item.statuses.filter(value => value === 'pending' || value === 'accepted').join(' and ')}` : ''}`} onPress={() => router.push({ pathname: '/(dashboard)/post-requests', params: { postId: item.id, postTitle: item.title, archive: isArchive ? '1' : '0' } })} style={columns > 1 ? [ui.card, ui.row, { padding: 14, gap: 12 }] : [ui.row, { paddingVertical: 14, paddingHorizontal: 10, gap: 12, borderBottomWidth: 1, borderBottomColor: C.line }]}><Ionicons name={item.type === 'found' ? 'cube-outline' : 'search-outline'} size={21} color={C.green} /><View style={{ flex: 1, minWidth: 0 }}><Text style={[ui.heading, { fontSize: 16 }]} numberOfLines={2}>{item.title}</Text><Text style={[ui.muted, { marginTop: 3 }]}>{item.type === 'found' ? 'Found post' : 'Lost post'}</Text>{!isArchive && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 7 }}>{['pending', 'accepted'].filter(value => item.statuses.includes(value)).map(value => <Badge key={value} label={value} tone={value === 'pending' ? 'orange' : 'green'} />)}</View>}</View><Ionicons name="chevron-forward" size={19} color={C.muted} /></TouchableOpacity>)}
    ListEmptyComponent={!loading && !error ? <Text style={[ui.muted, { textAlign: 'center', marginTop: 24 }]}>{hasFilter ? 'No matching requests. Try another search or status.' : isArchive ? 'Completed, declined, and cancelled requests will appear here.' : postSpecific ? 'No active requests for this post.' : 'No active requests yet. Responses to your posts and requests you send will appear here.'}</Text> : null}
    ListFooterComponent={more ? <TouchableOpacity disabled={loading} style={[ui.outline, { marginTop: 8 }]} onPress={() => load(page + 1)}><Text>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : loading && !claims.length ? <RequestListSkeleton postSpecific={postSpecific} archived={isArchive} columns={columns} gap={gap} /> : null} /></KeyboardAvoidingView>
    <MapSheet visible={filterOpen} onClose={() => setFilterOpen(false)} title="Filters" keyboardAware footer={<TouchableOpacity style={ui.button} accessibilityRole="button" onPress={() => { try { const from = postDateBound(draftRange.startDate, draftRange.startTime); const before = postDateBound(draftRange.endDate, draftRange.endTime, true); if (from && before && from >= before) throw new Error('The start must be before the end.'); if (!postSpecific) setType(draftType); setStatus(draftStatus); setDateRange({ ...draftRange, from, before }); setFilterOpen(false) } catch (e) { setDateError(e.message) } }}><Text style={ui.buttonText}>Apply filters</Text></TouchableOpacity>}>
      <SheetFormScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8 }}>
        <TouchableOpacity accessibilityRole="button" onPress={() => { setDraftType('all'); setDraftStatus('all'); setDraftRange(emptyRange); setDateError('') }} style={{ alignSelf: 'flex-end', paddingVertical: 8 }}><Text style={{ color: C.green, fontWeight: '700' }}>Reset</Text></TouchableOpacity>
        {!postSpecific && <><Text style={{ color: C.text, fontSize: 14, fontWeight: '700', marginBottom: 8 }}>Post type</Text><View style={[ui.row, { gap: 8, flexWrap: 'wrap', marginBottom: 16 }]}>{[['all', 'All'], ['lost', 'Lost'], ['found', 'Found']].map(([value, label]) => <TouchableOpacity key={value} accessibilityRole="radio" accessibilityState={{ checked: draftType === value }} onPress={() => setDraftType(value)} style={{ minHeight: 40, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: draftType === value ? C.green : C.line, backgroundColor: draftType === value ? C.sage : C.card, justifyContent: 'center' }}><Text style={{ color: draftType === value ? C.green : C.text, fontWeight: draftType === value ? '700' : '500' }}>{label}</Text></TouchableOpacity>)}</View></>}
        <Text style={{ color: C.text, fontSize: 14, fontWeight: '700', marginBottom: 8 }}>Request status</Text><View style={[ui.row, { gap: 8, flexWrap: 'wrap' }]}>{availableStatuses.map(([value, label]) => <TouchableOpacity key={value} accessibilityRole="radio" accessibilityState={{ checked: draftStatus === value }} onPress={() => setDraftStatus(value)} style={{ minHeight: 40, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: draftStatus === value ? C.green : C.line, backgroundColor: draftStatus === value ? C.sage : C.card, justifyContent: 'center' }}><Text style={{ color: draftStatus === value ? C.green : C.text, fontWeight: draftStatus === value ? '700' : '500' }}>{label}</Text></TouchableOpacity>)}</View>
        <Text style={{ color: C.text, fontSize: 14, fontWeight: '600', marginTop: 18, marginBottom: 4 }}>Date and time requested</Text><Text style={[ui.muted, { fontSize: 12, marginBottom: 10 }]}>Optional — uses your local time</Text>
        {[["From", "startDate", "startTime"], ["To", "endDate", "endTime"]].map(([label, dateKey, timeKey]) => <FilterDateField key={label} label={label} date={draftRange[dateKey]} time={draftRange[timeKey]} onChange={({ date, time }) => { setDraftRange(previous => ({ ...previous, [dateKey]: date, [timeKey]: time })); setDateError('') }} />)}
        {!!dateError && <Text style={ui.error} accessibilityLiveRegion="polite">{dateError}</Text>}
      </SheetFormScrollView>
    </MapSheet>
  </View>
}

export default function ClaimsTab() {
  const { isAdmin } = useIsAdmin()
  return isAdmin ? <ModerationQueue mode="tab" /> : <Claims />
}
