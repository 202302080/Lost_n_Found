import { footerBottomPadding } from '../../../lib/safeArea'
import { errorMessage } from '../../../lib/errors'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Animated, FlatList, Keyboard, Modal, PanResponder, Pressable, RefreshControl, ScrollView, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { C, PostRow, ui } from '../../../components/AppUI'
import { FadeIn, PostListSkeleton } from '../../../components/MotionUI'
import AdminDashboard from '../../../components/admin/AdminDashboard'
import { listPosts } from '../../../lib/data'
import { postDateBound } from '../../../lib/postDateFilter'
import PostTypeFilter from '../../../components/PostTypeFilter'
import FilterDateField from '../../../components/FilterDateField'
import { useIsAdmin } from '../../../hooks/useIsAdmin'
import { useUser } from '../../../hooks/useUser'
import { useNotifications } from '../../../contexts/NotificationsContext'
import { useTabletLayout } from '../../../lib/tabletLayout'

const PAGE_SIZE = 20
export function FeedScreen({ allPosts = false }) {
  const router = useRouter(); const params = useLocalSearchParams(); const insets = useSafeAreaInsets(); const { user, postsVersion } = useUser()
  const { unread, refresh: refreshNotifications } = useNotifications()
  const [posts, setPosts] = useState([]); const [type, setType] = useState(allPosts && ['all', 'lost', 'found'].includes(params.type) ? params.type : 'all'); const [status, setStatus] = useState(allPosts && ['active', 'returned', 'all'].includes(params.status) ? params.status : 'active')
  const [recentLimit, setRecentLimit] = useState(0)
  const [statusOpen, setStatusOpen] = useState(false)
  const sheetProgress = useRef(new Animated.Value(0)).current
  const sheetDrag = useRef(new Animated.Value(0)).current
  const closingSheet = useRef(false)
  function closeFilters() {
    if (closingSheet.current) return
    closingSheet.current = true
    Animated.parallel([
      Animated.timing(sheetProgress, { toValue: 0, duration: 180, useNativeDriver: true }),
      Animated.timing(sheetDrag, { toValue: 0, duration: 180, useNativeDriver: true }),
    ]).start(() => { closingSheet.current = false; setStatusOpen(false) })
  }
  const sheetPan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, gesture) => gesture.dy > 5 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
    onPanResponderMove: (_, gesture) => sheetDrag.setValue(Math.max(0, gesture.dy)),
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dy > 80 || (gesture.dy > 10 && gesture.vy > 0.8)) closeFilters()
      else Animated.spring(sheetDrag, { toValue: 0, useNativeDriver: true }).start()
    },
    onPanResponderTerminate: () => Animated.spring(sheetDrag, { toValue: 0, useNativeDriver: true }).start(),
  })).current
  useEffect(() => { if (statusOpen) { sheetDrag.setValue(0); sheetProgress.setValue(0); Animated.timing(sheetProgress, { toValue: 1, duration: 240, useNativeDriver: true }).start() } }, [statusOpen, sheetProgress, sheetDrag])
  const [draftType, setDraftType] = useState('all')
  const [draftStatus, setDraftStatus] = useState('active')
  const [dateRange, setDateRange] = useState(() => ({ startDate: allPosts && typeof params.startDate === 'string' ? params.startDate : '', startTime: allPosts && typeof params.startTime === 'string' ? params.startTime : '', endDate: allPosts && typeof params.endDate === 'string' ? params.endDate : '', endTime: allPosts && typeof params.endTime === 'string' ? params.endTime : '', from: allPosts && typeof params.from === 'string' && params.from ? params.from : null, before: allPosts && typeof params.before === 'string' && params.before ? params.before : null }))
  const [draftRange, setDraftRange] = useState({ startDate: '', startTime: '', endDate: '', endTime: '' })
  const [dateError, setDateError] = useState('')
  const { width: windowWidth } = useWindowDimensions()
  // Tablets: a wider page with posts in a grid (2 columns in portrait, 3 in
  // landscape). Phones keep the single-column list.
  const { tablet, wide, columns, gap: gridGap, cellWidth, contentStyle } = useTabletLayout()
  function openStatus() {
    Keyboard.dismiss()
    setDraftType(type)
    setDraftStatus(status)
    setDraftRange(dateRange)
    setDateError('')
    setStatusOpen(true)
  }
  const displayName = [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() || 'CVSU user'
  const [search, setSearch] = useState(allPosts && typeof params.search === 'string' ? params.search : ''); const [query, setQuery] = useState(allPosts && typeof params.search === 'string' ? params.search : ''); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(true)
  useEffect(() => {
    if (!allPosts) return
    setType(['all', 'lost', 'found'].includes(params.type) ? params.type : 'all')
    setStatus(['active', 'returned', 'all'].includes(params.status) ? params.status : 'active')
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
  const showingAll = allPosts
  const searchPending = search !== query
  const visiblePosts = searchPending ? [] : showingAll ? posts : posts.slice(0, recentLimit)
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning,' : hour < 18 ? 'Good afternoon,' : 'Good evening,'
  const requestId = useRef(0)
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
  const load = useCallback(async (next = 0) => {
    const request = ++requestId.current; setLoading(true); setError('')
    try {
      const result = await listPosts({ type: type === 'all' ? undefined : type, status: status === 'all' ? undefined : status, search: query, from: dateRange.from, before: dateRange.before, page: next, pageSize: PAGE_SIZE, includeCount: !allPosts && next === 0 })
      if (request !== requestId.current) return
      const rows = Array.isArray(result) ? result : result.posts
      if (!allPosts && next === 0) setRecentLimit(Math.ceil((result.count || 0) * 0.3))
      setPosts(prev => next ? [...prev, ...rows] : rows); setPage(next); setMore(rows.length === PAGE_SIZE)
    }
    catch (e) { if (request === requestId.current) setError(errorMessage(e, 'Could not load posts. Please try again.')) } finally { if (request === requestId.current) setLoading(false) }
  }, [allPosts, type, status, query, dateRange.from, dateRange.before])
  useFocusEffect(useCallback(() => { load(0); refreshNotifications() }, [load, postsVersion, refreshNotifications]))
  return <View style={ui.page}><KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" automaticOffset><FlatList key={`feed-${columns}`} numColumns={columns} columnWrapperStyle={columns > 1 ? { gap: gridGap } : undefined} data={visiblePosts} keyExtractor={item => item.id} style={{ flex: 1 }} contentContainerStyle={[ui.content, { paddingTop: tablet ? 20 : 18, flexGrow: 1 }, contentStyle]} refreshControl={<RefreshControl refreshing={loading && page === 0} onRefresh={() => load(0)} />} keyboardShouldPersistTaps="handled"
    ListHeaderComponent={<>
      {allPosts ? <View style={[ui.row, { marginBottom: 22, gap: 14, minHeight: 56 }]}><TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} onPress={() => router.canGoBack() ? router.back() : router.navigate('/(dashboard)/feed')}><Ionicons name="chevron-back" size={26} color={C.text} /></TouchableOpacity><Text style={[ui.title, { fontSize: 24 }]}>All posts</Text></View> : <View style={[ui.row, { marginBottom: 22, gap: 14, minHeight: 56 }]}>
        <View style={{ flex: 1, minWidth: 0 }}><Text style={{ color: C.muted, fontSize: 14 }}>{greeting}</Text><Text accessibilityRole="header" style={[ui.title, { fontSize: windowWidth < 350 ? 21 : 24, marginTop: 3 }]} numberOfLines={2}>{displayName}</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'} onPress={() => router.navigate('/(dashboard)/notifications')} android_ripple={{ color: '#20573324', borderless: false }} style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? '#20573314' : 'transparent' })}><Ionicons name="notifications-outline" size={25} color={C.green} />{unread > 0 && <View style={{ position: 'absolute', top: 3, right: 2, minWidth: 18, height: 18, paddingHorizontal: 3, borderRadius: 9, backgroundColor: '#b84230', alignItems: 'center', justifyContent: 'center' }}><Text allowFontScaling={false} style={{ color: 'white', fontSize: 10, fontWeight: '700' }}>{unread > 99 ? '99+' : unread}</Text></View>}</Pressable>
      </View>}
      <View style={wide ? [ui.row, { gap: 14, marginBottom: 22 }] : null}><View style={[ui.row, { gap: 10, marginBottom: wide ? 0 : 14 }, wide && { flex: 1, minWidth: 0 }]}><View style={[ui.row, ui.input, { flex: 1, minWidth: 0, backgroundColor: C.group, borderColor: C.group, borderRadius: 16 }]}><Ionicons name="search" size={20} color={C.muted} /><TextInput value={search} onChangeText={setSearch} placeholder="Search items" placeholderTextColor={C.muted} accessibilityLabel="Search lost and found items" style={{ flex: 1, minWidth: 0, marginLeft: 10, padding: 0, color: C.text, fontSize: 15 }} /></View><View><TouchableOpacity onPress={openStatus} style={[ui.input, { width: 48, height: 48, padding: 0, borderRadius: 16, borderColor: C.group, backgroundColor: C.group, alignItems: 'center', justifyContent: 'center' }]} accessibilityRole="button" accessibilityLabel={`Open filters. Type: ${type}, status: ${status}`} accessibilityState={{ expanded: statusOpen }}><MaterialCommunityIcons name="tune-variant" size={21} color={C.text} /></TouchableOpacity></View></View>
      <PostTypeFilter value={type} onChange={setType} style={[{ marginBottom: wide ? 0 : 22 }, wide && { width: 380 }]} /></View>
      <View style={[ui.row, { justifyContent: 'space-between', gap: 12, marginBottom: 14 }]}><Text accessibilityRole="header" style={[ui.heading, { color: C.text, fontSize: 17, flexShrink: 1 }]}>{allPosts ? 'Browse posts' : 'Recent posts'}</Text>{!showingAll && posts.length > 0 && <TouchableOpacity accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/all-posts', params: { type, status, search, startDate: dateRange.startDate, startTime: dateRange.startTime, endDate: dateRange.endDate, endTime: dateRange.endTime, from: dateRange.from || '', before: dateRange.before || '' } })} hitSlop={8} style={{ paddingVertical: 6 }}><Text style={{ color: C.green, fontWeight: '700', fontSize: 14 }}>View all</Text></TouchableOpacity>}</View>
      {!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" onPress={() => load()} style={[ui.outline, { marginBottom: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>}
    </>}
    renderItem={({ item }) => { const row = <FadeIn><PostRow post={item} cardStyle={{ backgroundColor: C.group, borderColor: C.group, borderRadius: 16, padding: 10 }} onPress={() => router.push({ pathname: '/(dashboard)/post/[id]', params: { id: item.id } })} /></FadeIn>; return columns > 1 ? <View style={{ width: cellWidth }}>{row}</View> : row }}
    ListEmptyComponent={searchPending || (loading && !posts.length) ? <PostListSkeleton count={allPosts ? 4 : 3} grouped columns={columns} /> : !error ? <View style={{ flex: 1, minHeight: 260, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 30 }}><View style={{ width: 54, height: 54, borderRadius: 14, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}><Ionicons name={hasFilters ? 'search-outline' : 'file-tray-outline'} size={28} color={C.green} /></View><Text style={[ui.heading, { fontSize: 19, textAlign: 'center' }]}>{hasFilters ? 'No matching posts' : 'No active posts yet'}</Text><Text style={[ui.muted, { textAlign: 'center', lineHeight: 21, marginTop: 7 }]}>{hasFilters ? 'Try a different search or filter.' : 'Lost and found posts will appear here.'}</Text><TouchableOpacity accessibilityRole="button" onPress={() => { if (hasFilters) clearFilters(); else router.navigate('/(dashboard)/create') }} style={[ui.button, { minHeight: 44, marginTop: 20, paddingHorizontal: 26 }]}><Text style={ui.buttonText}>{hasFilters ? 'Clear filters' : 'Create a post'}</Text></TouchableOpacity></View> : null}
    ListEmptyComponentStyle={{ flexGrow: 1 }}
    ListFooterComponent={!searchPending && more && posts.length && (showingAll || posts.length < recentLimit) ? <TouchableOpacity disabled={loading} style={[ui.outline, { marginVertical: 12 }]} onPress={() => load(page + 1)}><Text>{loading ? 'Loading…' : 'Load more'}</Text></TouchableOpacity> : null} /></KeyboardAvoidingView>
    <Modal transparent statusBarTranslucent visible={statusOpen} animationType="none" onRequestClose={closeFilters}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#16231b', opacity: sheetProgress.interpolate({ inputRange: [0, 1], outputRange: [0, 0.30] }) }} />
        <Pressable style={{ flex: 1 }} onPress={closeFilters} accessibilityRole="button" accessibilityLabel="Close filters" />
        <Animated.View style={{ backgroundColor: C.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '85%', paddingBottom: footerBottomPadding(insets.bottom), transform: [{ translateY: Animated.add(sheetProgress.interpolate({ inputRange: [0, 1], outputRange: [500, 0] }), sheetDrag) }] }}>
          <View {...sheetPan.panHandlers} collapsable={false} style={{ alignItems: 'center', justifyContent: 'center', height: 44 }}><View pointerEvents="none" style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: C.line }} /></View>
          <View style={[ui.row, { justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 10 }]}>
            <TouchableOpacity onPress={closeFilters} accessibilityRole="button" accessibilityLabel="Close filters" hitSlop={10}><Ionicons name="close" size={24} color={C.text} /></TouchableOpacity>
            <View {...sheetPan.panHandlers} collapsable={false} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 44 }}><Text pointerEvents="none" style={[ui.heading, { fontSize: 19 }]}>Filters</Text></View>
            <TouchableOpacity onPress={() => { setDraftType('all'); setDraftStatus('active'); setDraftRange({ startDate: '', startTime: '', endDate: '', endTime: '' }); setDateError('') }} accessibilityRole="button" hitSlop={10}><Text style={{ color: C.green, fontWeight: '700' }}>Reset</Text></TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 4 }}>
            {[["Post type", draftType, setDraftType, [['all', 'All'], ['lost', 'Lost'], ['found', 'Found']]], ["Status", draftStatus, setDraftStatus, [['active', 'Active'], ['returned', 'Returned'], ['all', 'All']]]].map(([label, selected, setSelected, choices]) => <View key={label} style={{ marginTop: 10 }}><Text style={{ color: C.text, fontSize: 14, fontWeight: '700', marginBottom: 8 }}>{label}</Text><View style={[ui.row, { gap: 8, flexWrap: 'wrap' }]}>{choices.map(([value, title]) => <TouchableOpacity key={value} accessibilityRole="radio" accessibilityState={{ checked: selected === value }} onPress={() => setSelected(value)} style={{ minHeight: 40, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: selected === value ? C.green : C.line, backgroundColor: selected === value ? C.sage : C.card, justifyContent: 'center' }}><Text style={{ color: selected === value ? C.green : C.text, fontWeight: selected === value ? '700' : '500' }}>{title}</Text></TouchableOpacity>)}</View></View>)}
            <Text style={{ color: C.text, fontSize: 14, fontWeight: '700', marginTop: 18, marginBottom: 4 }}>Date and time posted</Text><Text style={[ui.muted, { fontSize: 12, marginBottom: 10 }]}>Optional ? uses your local time</Text>
            {[["From", "startDate", "startTime"], ["To", "endDate", "endTime"]].map(([label, dateKey, timeKey]) => <FilterDateField key={label} label={label} date={draftRange[dateKey]} time={draftRange[timeKey]} onChange={({ date, time }) => { setDraftRange(previous => ({ ...previous, [dateKey]: date, [timeKey]: time })); setDateError('') }} />)}
            {!!dateError && <Text style={ui.error} accessibilityLiveRegion="polite">{dateError}</Text>}
          </ScrollView>
          <View style={{ paddingHorizontal: 20, paddingTop: 12 }}><TouchableOpacity style={ui.button} accessibilityRole="button" onPress={() => { try { const from = postDateBound(draftRange.startDate, draftRange.startTime); const before = postDateBound(draftRange.endDate, draftRange.endTime, true); if (from && before && from >= before) throw new Error('The start must be before the end.'); setType(draftType); setStatus(draftStatus); setDateRange({ ...draftRange, from, before }); closeFilters() } catch (e) { setDateError(e.message) } }}><Text style={ui.buttonText}>Apply filters</Text></TouchableOpacity></View>
        </Animated.View>
      </View>
    </Modal>
  </View>
}

export default function Feed() {
  const { isAdmin } = useIsAdmin()
  return isAdmin ? <AdminDashboard mode="tab" /> : <FeedScreen />
}
