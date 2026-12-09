import { errorMessage } from '../../../lib/errors'
import { CREATE_BUTTON_CLEARANCE } from '../../../components/DashboardTabs'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, FlatList, Keyboard, Pressable, RefreshControl, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { Image } from 'expo-image'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { Badge, C, EmptyState, PostRow, PostStatusBadge, ui } from '../../../components/AppUI'
import { Avatar, PageHeader } from '../../../components/AccountUI'
import MapSheet from '../../../components/MapSheet'
import SheetFormScrollView from '../../../components/SheetFormScrollView'
import { FadeIn, FeedSkeleton, PostListSkeleton } from '../../../components/MotionUI'
import AdminDashboard from '../../../components/admin/AdminDashboard'
import { imageUrl, listMyLostPosts, listPosts } from '../../../lib/data'
import { postDateBound } from '../../../lib/postDateFilter'
import PostTypeFilter from '../../../components/PostTypeFilter'
import FilterDateField from '../../../components/FilterDateField'
import { useIsAdmin } from '../../../hooks/useIsAdmin'
import { useUser } from '../../../hooks/useUser'
import { useNotifications } from '../../../contexts/NotificationsContext'
import { useTabletLayout } from '../../../lib/tabletLayout'
import { useNetworkState } from 'expo-network'
import { clearListCache, getListCache, getListRevision, putListCache } from '../../../lib/listCache'

const PAGE_SIZE = 20
// Status filter values. "Open" and "In handover" are both active posts.
const STATUSES = [['active', 'Active'], ['open', 'Open'], ['in_progress', 'In handover'], ['returned', 'Returned'], ['all', 'All']]
const STATUS_QUERY = { active: { status: 'active' }, open: { status: 'active', handover: 'open' }, in_progress: { status: 'active', handover: 'in_progress' }, returned: { status: 'returned' }, all: {} }
const statusLabel = value => STATUSES.find(([key]) => key === value)?.[1] || 'Active'

// Your own active lost posts, pinned above the feed with their handover state.
function PinnedLostItems({ posts, onOpen }) {
  return <View style={{ marginBottom: 4 }}>
    <View style={[ui.row, { gap: 8, marginBottom: 10 }]}><MaterialCommunityIcons name="pin-outline" size={18} color={C.green} /><Text accessibilityRole="header" style={[ui.heading, { fontSize: 16, flex: 1 }]}>Your lost items</Text><Text style={[ui.muted, { fontSize: 12 }]}>{posts.length} active</Text></View>
    {posts.map(post => {
      const state = post.acceptedClaimId ? { icon: 'swap-horizontal-outline', color: C.green, text: 'Handover in progress · open request' }
        : post.pendingCount ? { icon: 'mail-unread-outline', color: '#8b390d', text: `${post.pendingCount} request${post.pendingCount === 1 ? '' : 's'} to review` }
        : { icon: 'time-outline', color: C.muted, text: 'No requests yet' }
      return <TouchableOpacity key={post.id} accessibilityRole="button" accessibilityLabel={`Your lost item: ${post.item}. ${state.text}`} onPress={() => onOpen(post)} style={[ui.card, ui.row, { gap: 12, padding: 10, borderColor: '#cbd9b8' }]}>
        {post.imageUrl ? <Image source={{ uri: post.imageUrl }} cachePolicy="memory" style={{ width: 56, height: 56, borderRadius: 10, backgroundColor: C.group }} contentFit="cover" /> : <View style={{ width: 56, height: 56, borderRadius: 10, backgroundColor: C.group, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="image-outline" size={22} color={C.muted} /></View>}
        <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
          <View style={[ui.row, { gap: 8 }]}><Text numberOfLines={1} style={[ui.heading, { fontSize: 16, flex: 1 }]}>{post.item}</Text><PostStatusBadge post={post} /></View>
          <View style={[ui.row, { gap: 6 }]}><Ionicons name={state.icon} size={16} color={state.color} /><Text numberOfLines={1} style={{ flex: 1, color: state.color, fontSize: 13, fontWeight: post.acceptedClaimId || post.pendingCount ? '700' : '400' }}>{state.text}</Text></View>
        </View>
        <Ionicons name="chevron-forward" size={19} color={C.muted} />
      </TouchableOpacity>
    })}
    <View accessibilityRole="header" style={[ui.row, { gap: 10, marginTop: 6, marginBottom: 16 }]}><View style={{ flex: 1, height: 1, backgroundColor: C.line }} /><Text style={{ color: C.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.4 }}>LATEST POSTS</Text><View style={{ flex: 1, height: 1, backgroundColor: C.line }} /></View>
  </View>
}
function FeedCard({ post, onPress }) {
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${post.type} item: ${post.item}. Open post details`} onPress={onPress} style={[ui.card, { padding: 0, overflow: 'hidden', marginBottom: 16 }]}>
    <View style={[ui.row, { padding: 14, gap: 10 }]}><Avatar uri={post.avatar} size={40} /><View style={{ flex: 1 }}><Text style={{ color: C.text, fontWeight: '700' }}>{post.user}</Text><Text style={[ui.muted, { fontSize: 12, marginTop: 3 }]}>{new Date(post.created_at).toLocaleDateString()}</Text></View><Badge label={post.type} type={post.type} /></View>
    {post.imageUrl ? <Image source={{ uri: post.imageUrl }} cachePolicy="memory" style={{ width: '100%', aspectRatio: 1.25, backgroundColor: C.group }} contentFit="cover" /> : <View style={{ minHeight: 120, backgroundColor: C.group, justifyContent: 'center', alignItems: 'center' }}><Ionicons name="image-outline" size={32} color={C.muted} /><Text style={[ui.muted, { marginTop: 6 }]}>No photo provided</Text></View>}
    <View style={{ padding: 14 }}><View style={[ui.row, { gap: 8, alignItems: 'flex-start' }]}><Text style={[ui.heading, { flex: 1, fontSize: 17 }]}>{post.item}</Text><PostStatusBadge post={post} /></View>{!!post.description && <Text numberOfLines={3} style={{ color: C.text, lineHeight: 21, marginTop: 7 }}>{post.description}</Text>}<View style={[ui.row, { gap: 5, marginTop: 10 }]}><Ionicons name="location-outline" size={16} color={C.muted} /><Text numberOfLines={1} style={[ui.muted, { flex: 1, fontSize: 13 }]}>{post.location}</Text></View><Text style={{ color: C.green, fontWeight: '700', marginTop: 12 }}>View post</Text></View>
  </TouchableOpacity>
}

export function FeedScreen({ allPosts = false }) {
  const router = useRouter(); const params = useLocalSearchParams(); const { postsVersion, user } = useUser()
  const network = useNetworkState()
  const offline = network.isConnected === false || network.isInternetReachable === false
  const [resumeCount, setResumeCount] = useState(0)
  useEffect(() => { const sub = AppState.addEventListener('change', state => { if (state === 'active') setResumeCount(value => value + 1) }); return () => sub.remove() }, [])
  const { unread, refresh: refreshNotifications } = useNotifications()
  const [posts, setPosts] = useState([]); const [pinned, setPinned] = useState([]); const [type, setType] = useState(allPosts && ['all', 'lost', 'found'].includes(params.type) ? params.type : 'all'); const [status, setStatus] = useState(allPosts && STATUSES.some(([key]) => key === params.status) ? params.status : 'active')
  const [statusOpen, setStatusOpen] = useState(false)
  const [draftType, setDraftType] = useState('all')
  const [draftStatus, setDraftStatus] = useState('active')
  const [dateRange, setDateRange] = useState(() => ({ startDate: allPosts && typeof params.startDate === 'string' ? params.startDate : '', startTime: allPosts && typeof params.startTime === 'string' ? params.startTime : '', endDate: allPosts && typeof params.endDate === 'string' ? params.endDate : '', endTime: allPosts && typeof params.endTime === 'string' ? params.endTime : '', from: allPosts && typeof params.from === 'string' && params.from ? params.from : null, before: allPosts && typeof params.before === 'string' && params.before ? params.before : null }))
  const [draftRange, setDraftRange] = useState({ startDate: '', startTime: '', endDate: '', endTime: '' })
  const [dateError, setDateError] = useState('')
  // Tablets: a wider page with posts in a grid (2 columns in portrait, 3 in
  // landscape). Phones keep the single-column list.
  const { tablet, wide, columns: gridColumns, gap: gridGap, cellWidth, contentStyle } = useTabletLayout()
  const columns = allPosts ? gridColumns : 1
  function openStatus() {
    Keyboard.dismiss()
    setDraftType(type)
    setDraftStatus(status)
    setDraftRange(dateRange)
    setDateError('')
    setStatusOpen(true)
  }
  const [search, setSearch] = useState(allPosts && typeof params.search === 'string' ? params.search : ''); const [query, setQuery] = useState(allPosts && typeof params.search === 'string' ? params.search : ''); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(true)
  useEffect(() => {
    if (allPosts || !['lost', 'found'].includes(params.walkthroughType)) return
    setType(params.walkthroughType)
    router.setParams({ walkthroughType: undefined })
  }, [allPosts, params.walkthroughType, router])
  useEffect(() => {
    if (!allPosts) return
    setType(['all', 'lost', 'found'].includes(params.type) ? params.type : 'all')
    setStatus(STATUSES.some(([key]) => key === params.status) ? params.status : 'active')
    setSearch(typeof params.search === 'string' ? params.search : '')
    setDateRange({
      startDate: typeof params.startDate === 'string' ? params.startDate : '',
      startTime: typeof params.startTime === 'string' ? params.startTime : '',
      endDate: typeof params.endDate === 'string' ? params.endDate : '',
      endTime: typeof params.endTime === 'string' ? params.endTime : '',
      from: typeof params.from === 'string' && params.from ? params.from : null,
      before: typeof params.before === 'string' && params.before ? params.before : null,
    })
  }, [allPosts, params.type, params.status, params.search, params.startDate, params.startTime, params.endDate, params.endTime, params.from, params.before])
  const hasFilters = Boolean(search.trim()) || type !== 'all' || status !== 'active' || Boolean(dateRange.from || dateRange.before)
  const searchPending = search !== query
  const cacheKey = JSON.stringify(['feed', allPosts, type, status, query, dateRange.from, dateRange.before])
  const cacheRevision = useRef(null)
  const cacheImageTime = useRef(0)
  const rowsRef = useRef([])
  const pinnedRef = useRef([])
  const prefetchAllowed = useRef(false)
  const prefetchInFlight = useRef(false)
  const prefetchRequested = useRef(false)
  const prefetchSeen = useRef(new Set())
  const lastVisibleIndex = useRef(-1)
  const prefetchNext = useCallback(async () => {
    if (!prefetchAllowed.current) return
    if (prefetchInFlight.current) { prefetchRequested.current = true; return }
    prefetchInFlight.current = true
    try {
      const candidates = rowsRef.current.slice(lastVisibleIndex.current + 1, lastVisibleIndex.current + 4)
      for (const post of candidates) {
        if (!prefetchAllowed.current) break
        const url = post.imageUrl
        if (!url || prefetchSeen.current.has(url)) continue
        try {
          if (await Image.prefetch(url, 'memory')) {
            prefetchSeen.current.add(url)
            if (prefetchSeen.current.size > 50) prefetchSeen.current.delete(prefetchSeen.current.values().next().value)
          }
        } catch (_) { /* A visible image can still load normally. */ }
      }
    } finally {
      prefetchInFlight.current = false
      if (prefetchRequested.current) { prefetchRequested.current = false; if (prefetchAllowed.current) prefetchNext() }
    }
  }, [])
  const onViewableItemsChanged = useRef(({ viewableItems }) => {
    const indexes = viewableItems.map(item => item.index).filter(index => index != null)
    if (indexes.length) { lastVisibleIndex.current = Math.max(...indexes); prefetchNext() }
  }).current
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 20 }).current
  useEffect(() => { lastVisibleIndex.current = -1; prefetchSeen.current.clear() }, [cacheKey])
  // Pinned rows are your active lost posts, so hide them for found-only or returned filters.
  const showPinned = !allPosts && !!user?.id && type !== 'found' && status !== 'returned'
  const pinnedIds = new Set(showPinned ? pinned.map(post => post.id) : [])
  const visiblePosts = searchPending ? [] : pinnedIds.size ? posts.filter(post => !pinnedIds.has(post.id)) : posts
  useEffect(() => { if (!allPosts) prefetchNext() }, [posts, allPosts, prefetchNext])
  const requestId = useRef(0)
  const pendingPage = useRef(false)
  const searchTimer = useRef(null)
  useEffect(() => {
    searchTimer.current = setTimeout(() => setQuery(search), 350)
    return () => clearTimeout(searchTimer.current)
  }, [search])
  function clearFilters() {
    clearTimeout(searchTimer.current)
    Keyboard.dismiss()
    setSearch('')
    setQuery('')
    setType('all')
    setStatus('active')
    setDateRange({ startDate: '', startTime: '', endDate: '', endTime: '', from: null, before: null })
  }
  const load = useCallback(async (next = 0, revision = null) => {
    if (next > 0 && pendingPage.current) return
    pendingPage.current = true
    const request = ++requestId.current; setLoading(true); setError('')
    try {
      if (next && cacheRevision.current) { const currentRevision = await getListRevision(); if (request !== requestId.current) return; if (currentRevision !== cacheRevision.current) { await load(0, currentRevision); return } }
      if (!next && !revision) { try { revision = await getListRevision() } catch (_) { revision = null } }
      if (request !== requestId.current) return
      const statusQuery = STATUS_QUERY[status] || STATUS_QUERY.active
      const wantPinned = !next && !allPosts && user?.id && type !== 'found' && status !== 'returned'
      const [result, pinnedRows] = await Promise.all([
        listPosts({ type: type === 'all' ? undefined : type, ...statusQuery, search: query, from: dateRange.from, before: dateRange.before, page: next, pageSize: PAGE_SIZE }),
        wantPinned ? listMyLostPosts(user.id, { handover: statusQuery.handover, search: query, from: dateRange.from, before: dateRange.before }) : null,
      ])
      if (request !== requestId.current) return
      if (!next) pinnedRef.current = pinnedRows || []
      if (next && cacheRevision.current) { const currentRevision = await getListRevision(); if (request !== requestId.current) return; if (currentRevision !== cacheRevision.current) { await load(0, currentRevision); return } }
      const rows = Array.isArray(result) ? result : result.posts
      if (!next) { cacheRevision.current = revision; cacheImageTime.current = Date.now() }
      const combined = next ? [...rowsRef.current, ...rows] : rows
      rowsRef.current = combined; setPosts(combined); setPinned(pinnedRef.current)
      if (cacheRevision.current) putListCache(user?.id, cacheKey, { rows: combined, pinned: pinnedRef.current, page: next, more: rows.length === PAGE_SIZE, revision: cacheRevision.current, imageTime: cacheImageTime.current })
      setPage(next); setMore(rows.length === PAGE_SIZE)
    }
    catch (e) { if (request === requestId.current) setError(errorMessage(e, 'Could not load posts. Please try again.')) } finally { if (request === requestId.current) { pendingPage.current = false; setLoading(false) } }
  }, [allPosts, type, status, query, dateRange.from, dateRange.before, cacheKey, user?.id])
  useFocusEffect(useCallback(() => {
    let active = true
    prefetchAllowed.current = false
    const cached = getListCache(user?.id, cacheKey)
    if (cached) { rowsRef.current = cached.rows; pinnedRef.current = cached.pinned || []; setPinned(pinnedRef.current); setPosts(cached.rows); setPage(cached.page); setMore(cached.more); setLoading(false); cacheRevision.current = cached.revision; cacheImageTime.current = cached.imageTime }
    else { rowsRef.current = []; pinnedRef.current = []; setPinned([]); setPosts([]); setPage(0); setMore(true); setLoading(true) }
    refreshNotifications()
    if (offline) { if (cached) setError('Offline. Showing previously loaded posts.'); else { setLoading(false); setError('Connect to the internet to load posts.') } return () => { active = false; prefetchAllowed.current = false; requestId.current++ } }
    ;(async () => {
      try {
        const revision = await getListRevision()
        if (!active) return
        if (cached && cached.revision === revision) {
          if (Date.now() - cached.imageTime >= 45 * 60 * 1000) {
            let imageRefreshFailed = false
            const renew = list => Promise.all(list.map(async post => {
              const [avatar, postImage] = await Promise.all([imageUrl('avatars', post.profiles?.avatar_path), imageUrl('post-images', post.image_path)])
              if ((post.profiles?.avatar_path && !avatar) || (post.image_path && !postImage)) imageRefreshFailed = true
              return { ...post, avatar: avatar || post.avatar, imageUrl: postImage || post.imageUrl }
            }))
            const [rows, pinnedRows] = await Promise.all([renew(cached.rows), renew(cached.pinned || [])])
            if (!active) return
            cacheImageTime.current = imageRefreshFailed ? cached.imageTime : Date.now(); rowsRef.current = rows; pinnedRef.current = pinnedRows; setPosts(rows); setPinned(pinnedRows)
            putListCache(user?.id, cacheKey, { ...cached, rows, pinned: pinnedRows, imageTime: cacheImageTime.current })
          }
          prefetchAllowed.current = !allPosts && network.type === 'WIFI'
          prefetchNext(); setError(''); return
        }
        await load(0, revision)
        if (active) { prefetchAllowed.current = !allPosts && network.type === 'WIFI'; prefetchNext() }
      } catch (err) { if (active) { if (err?.message?.includes('Account access is unavailable')) { clearListCache(user?.id); rowsRef.current = []; setPosts([]); setLoading(false); setError('Account access is unavailable. Please reconnect or sign in again.') } else if (cached) setError('Could not check for updates. Showing previously loaded posts.'); else load(0) } }
    })()
    return () => { active = false; prefetchAllowed.current = false; requestId.current++; pendingPage.current = false }
  }, [load, cacheKey, user?.id, postsVersion, refreshNotifications, offline, resumeCount, allPosts, network.type, prefetchNext]))
  return <View style={ui.page}><KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" automaticOffset><FlatList key={`feed-${columns}`} numColumns={columns} columnWrapperStyle={columns > 1 ? { gap: gridGap } : undefined} data={visiblePosts} keyExtractor={item => item.id} onViewableItemsChanged={onViewableItemsChanged} viewabilityConfig={viewabilityConfig} style={{ flex: 1 }} contentContainerStyle={[ui.content, { paddingTop: allPosts ? 18 : 8, paddingBottom: CREATE_BUTTON_CLEARANCE, flexGrow: 1 }, allPosts ? contentStyle : { maxWidth: 620 }]} onEndReached={() => { if (!allPosts && !loading && !error && !searchPending && more && posts.length) load(page + 1) }} onEndReachedThreshold={0.5} refreshControl={<RefreshControl refreshing={loading && page === 0} onRefresh={() => load(0)} />} keyboardShouldPersistTaps="handled"
    ListHeaderComponent={<>
      {allPosts ? <PageHeader title="All posts" onBack={() => router.canGoBack() ? router.back() : router.navigate('/(dashboard)/feed')} /> : <View style={[ui.tabHeader, { marginBottom: 16 }]}>
        <Text accessibilityRole="header" style={[ui.title, { flex: 1 }]}>Lost &amp; Found</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'} onPress={() => router.navigate('/(dashboard)/notifications')} android_ripple={{ color: '#20573324', borderless: false }} style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? '#20573314' : 'transparent' })}><Ionicons name="notifications-outline" size={24} color={C.green} />{unread > 0 && <View style={{ position: 'absolute', top: 3, right: 2, minWidth: 18, height: 18, paddingHorizontal: 3, borderRadius: 9, backgroundColor: '#b84230', alignItems: 'center', justifyContent: 'center' }}><Text allowFontScaling={false} style={{ color: 'white', fontSize: 10, fontWeight: '700' }}>{unread > 99 ? '99+' : unread}</Text></View>}</Pressable>
      </View>}
      <View style={wide ? [ui.row, { gap: 14, marginBottom: 20 }] : null}><View style={[ui.row, { gap: 10, marginBottom: wide ? 0 : 12 }, wide && { flex: 1, minWidth: 0 }]}><View style={[ui.row, ui.input, { flex: 1, minWidth: 0, backgroundColor: C.card, borderColor: C.line, borderRadius: 12 }]}><Ionicons name="search" size={19} color={C.muted} /><TextInput value={search} onChangeText={setSearch} placeholder="Search items" placeholderTextColor={C.muted} accessibilityLabel="Search lost and found items" style={{ flex: 1, minWidth: 0, marginLeft: 10, padding: 0, color: C.text, fontSize: 15 }} /></View><TouchableOpacity onPress={openStatus} style={[ui.input, { width: 48, height: 48, padding: 0, borderRadius: 12, borderColor: hasFilters ? C.green : C.line, backgroundColor: hasFilters ? C.sage : C.card, alignItems: 'center', justifyContent: 'center' }]} accessibilityRole="button" accessibilityLabel={`Open filters. Type: ${type}, status: ${statusLabel(status)}`} accessibilityState={{ expanded: statusOpen }}><MaterialCommunityIcons name="tune-variant" size={21} color={hasFilters ? C.green : C.text} /></TouchableOpacity></View>
      <PostTypeFilter value={type} onChange={setType} style={[{ marginBottom: wide ? 0 : 20 }, wide && { width: 380 }]} /></View>
      {allPosts && <Text accessibilityRole="header" style={[ui.heading, { color: C.text, fontSize: 16, marginBottom: 12 }]}>Browse posts</Text>}
      {!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" onPress={() => load()} style={[ui.outline, { marginBottom: 12 }]}><Text style={{ color: C.green, fontWeight: '600' }}>Try again</Text></TouchableOpacity></View>}
      {showPinned && pinned.length > 0 && !searchPending && <PinnedLostItems posts={pinned} onOpen={post => post.acceptedClaimId ? router.push({ pathname: '/(dashboard)/request/[id]', params: { id: post.acceptedClaimId } }) : post.pendingCount ? router.push({ pathname: '/(dashboard)/post-requests', params: { postId: post.id, postTitle: post.item } }) : router.push({ pathname: '/(dashboard)/post/[id]', params: { id: post.id } })} />}
    </>}
    renderItem={({ item }) => { const onPress = () => router.push({ pathname: '/(dashboard)/post/[id]', params: { id: item.id } }); const row = <FadeIn>{allPosts ? <PostRow post={item} onPress={onPress} /> : <FeedCard post={item} onPress={onPress} />}</FadeIn>; return columns > 1 ? <View style={{ width: cellWidth }}>{row}</View> : row }}
    ListEmptyComponent={searchPending || (loading && !posts.length) ? allPosts ? <PostListSkeleton count={4} columns={columns} /> : <FeedSkeleton /> : !error ? <EmptyState icon={hasFilters ? 'search-outline' : 'file-tray-outline'} title={hasFilters ? 'No matching posts' : 'No active posts yet'} description={hasFilters ? 'Try a different search or filter.' : 'Lost and found posts will appear here.'} actionLabel={hasFilters ? 'Clear filters' : 'Create a post'} onAction={() => { if (hasFilters) clearFilters(); else router.navigate('/(dashboard)/create-post') }} /> : null}
    ListEmptyComponentStyle={{ flexGrow: 1 }}
    ListFooterComponent={!searchPending && more && posts.length ? allPosts ? <TouchableOpacity accessibilityRole="button" disabled={loading} style={[ui.outline, { marginVertical: 12 }]} onPress={() => load(page + 1)}><Text>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : loading ? <ActivityIndicator accessibilityLabel="Loading more posts" color={C.green} style={{ marginVertical: 18 }} /> : error ? <TouchableOpacity accessibilityRole="button" style={[ui.outline, { marginVertical: 12 }]} onPress={() => load(page + 1)}><Text>Retry loading more</Text></TouchableOpacity> : null : null} /></KeyboardAvoidingView>
    <MapSheet visible={statusOpen} onClose={() => setStatusOpen(false)} title="Filters" keyboardAware footer={<TouchableOpacity style={ui.button} accessibilityRole="button" onPress={() => { try { const from = postDateBound(draftRange.startDate, draftRange.startTime); const before = postDateBound(draftRange.endDate, draftRange.endTime, true); if (from && before && from >= before) throw new Error('The start must be before the end.'); setType(draftType); setStatus(draftStatus); setDateRange({ ...draftRange, from, before }); setStatusOpen(false) } catch (e) { setDateError(e.message) } }}><Text style={ui.buttonText}>Apply filters</Text></TouchableOpacity>}>
      <SheetFormScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8 }}>
        <TouchableOpacity accessibilityRole="button" onPress={() => { setDraftType('all'); setDraftStatus('active'); setDraftRange({ startDate: '', startTime: '', endDate: '', endTime: '' }); setDateError('') }} style={{ alignSelf: 'flex-end', paddingVertical: 8 }}><Text style={{ color: C.green, fontWeight: '600' }}>Reset</Text></TouchableOpacity>
        {[["Post type", draftType, setDraftType, [['all', 'All'], ['lost', 'Lost'], ['found', 'Found']]], ["Status and handover", draftStatus, setDraftStatus, STATUSES]].map(([label, selected, setSelected, choices]) => <View key={label} style={{ marginTop: 10 }}><Text style={{ color: C.text, fontSize: 14, fontWeight: '600', marginBottom: 8 }}>{label}</Text><View style={[ui.row, { gap: 8, flexWrap: 'wrap' }]}>{choices.map(([value, title]) => <TouchableOpacity key={value} accessibilityRole="radio" accessibilityState={{ checked: selected === value }} onPress={() => setSelected(value)} style={{ minHeight: 40, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: selected === value ? C.green : C.line, backgroundColor: selected === value ? C.sage : C.card, justifyContent: 'center' }}><Text style={{ color: selected === value ? C.green : C.text, fontWeight: selected === value ? '600' : '500' }}>{title}</Text></TouchableOpacity>)}</View></View>)}
        <Text style={{ color: C.text, fontSize: 14, fontWeight: '600', marginTop: 18, marginBottom: 4 }}>Date and time posted</Text><Text style={[ui.muted, { fontSize: 12, marginBottom: 10 }]}>Optional — uses your local time</Text>
        {[["From", "startDate", "startTime"], ["To", "endDate", "endTime"]].map(([label, dateKey, timeKey]) => <FilterDateField key={label} label={label} date={draftRange[dateKey]} time={draftRange[timeKey]} onChange={({ date, time }) => { setDraftRange(previous => ({ ...previous, [dateKey]: date, [timeKey]: time })); setDateError('') }} />)}
        {!!dateError && <Text style={ui.error} accessibilityLiveRegion="polite">{dateError}</Text>}
      </SheetFormScrollView>
    </MapSheet>
  </View>
}

export default function Feed() {
  const { isAdmin } = useIsAdmin()
  return isAdmin ? <AdminDashboard mode="tab" /> : <FeedScreen />
}
