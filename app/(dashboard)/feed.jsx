import { errorMessage } from '../../lib/errors'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Animated, FlatList, Image, Keyboard, Modal, Pressable, RefreshControl, ScrollView, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { C, PostRow, ui } from '../../components/AppUI'
import { FadeIn, MotionChoice, PostListSkeleton } from '../../components/MotionUI'
import { listPosts } from '../../lib/data'
import { postDateBound } from '../../lib/postDateFilter'
import FilterDateField from '../../components/FilterDateField'
import { useUser } from '../../hooks/useUser'

const PAGE_SIZE = 20
export function FeedScreen({ allPosts = false }) {
  const router = useRouter(); const insets = useSafeAreaInsets(); const { user, postsVersion } = useUser()
  const [posts, setPosts] = useState([]); const [type, setType] = useState('all'); const [status, setStatus] = useState('active')
  const [statusOpen, setStatusOpen] = useState(false)
  const sheetProgress = useRef(new Animated.Value(0)).current
  const closingSheet = useRef(false)
  function closeFilters() {
    if (closingSheet.current) return
    closingSheet.current = true
    Animated.timing(sheetProgress, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => { closingSheet.current = false; setStatusOpen(false) })
  }
  useEffect(() => { if (statusOpen) { sheetProgress.setValue(0); Animated.timing(sheetProgress, { toValue: 1, duration: 240, useNativeDriver: true }).start() } }, [statusOpen, sheetProgress])
  const [draftType, setDraftType] = useState('all')
  const [draftStatus, setDraftStatus] = useState('active')
  const [dateRange, setDateRange] = useState({ startDate: '', startTime: '', endDate: '', endTime: '', from: null, before: null })
  const [draftRange, setDraftRange] = useState({ startDate: '', startTime: '', endDate: '', endTime: '' })
  const [dateError, setDateError] = useState('')
  const { width: windowWidth } = useWindowDimensions()
  function openStatus() {
    Keyboard.dismiss()
    setDraftType(type)
    setDraftStatus(status)
    setDraftRange(dateRange)
    setDateError('')
    setStatusOpen(true)
  }
  const [avatarFailed, setAvatarFailed] = useState(false)
  const displayName = [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() || 'CVSU user'
  useEffect(() => { setAvatarFailed(false) }, [user?.profilePic])
  const [search, setSearch] = useState(''); const [query, setQuery] = useState(''); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(true)
  const hasFilters = Boolean(search.trim()) || type !== 'all' || status !== 'active' || Boolean(dateRange.from || dateRange.before)
  const showingAll = allPosts || hasFilters
  const visiblePosts = showingAll ? posts : posts.slice(0, 3)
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
    try { const rows = await listPosts({ type: type === 'all' ? undefined : type, status: status === 'all' ? undefined : status, search: query, from: dateRange.from, before: dateRange.before, page: next, pageSize: PAGE_SIZE }); if (request !== requestId.current) return; setPosts(prev => next ? [...prev, ...rows] : rows); setPage(next); setMore(rows.length === PAGE_SIZE) }
    catch (e) { if (request === requestId.current) setError(errorMessage(e, 'Could not load posts. Please try again.')) } finally { if (request === requestId.current) setLoading(false) }
  }, [type, status, query, dateRange.from, dateRange.before])
  useFocusEffect(useCallback(() => { load(0) }, [load, postsVersion]))
  return <View style={ui.page}><FlatList data={visiblePosts} keyExtractor={item => item.id} style={{ flex: 1 }} contentContainerStyle={[ui.content, { paddingTop: insets.top + 14, flexGrow: 1 }]} refreshControl={<RefreshControl refreshing={loading && page === 0} onRefresh={() => load(0)} />} keyboardShouldPersistTaps="handled"
    ListHeaderComponent={<>
      {allPosts ? <View style={[ui.row, { marginBottom: 22, gap: 14, minHeight: 56 }]}><TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} onPress={() => router.canGoBack() ? router.back() : router.navigate('/(dashboard)/feed')}><Ionicons name="chevron-back" size={26} color={C.text} /></TouchableOpacity><Text style={[ui.title, { fontSize: 24 }]}>All posts</Text></View> : <View style={[ui.row, { marginBottom: 22, gap: 14, minHeight: 56 }]}>
        <View style={{ flex: 1, minWidth: 0 }}><Text style={{ color: C.muted, fontSize: 15 }}>{greeting}</Text><Text style={[ui.title, { fontSize: windowWidth < 350 ? 21 : 24, marginTop: 3 }]} numberOfLines={2}>{displayName}</Text></View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Open profile" onPress={() => router.navigate('/(dashboard)/profile')} style={{ width: 54, height: 54, borderRadius: 27, overflow: 'hidden', backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center' }}>{user?.profilePic && !avatarFailed ? <Image source={{ uri: user.profilePic }} style={{ width: '100%', height: '100%' }} onError={() => setAvatarFailed(true)} /> : <Ionicons name="person" size={26} color={C.green} />}</TouchableOpacity>
      </View>}
      <View style={[ui.row, { gap: 10, marginBottom: 14 }]}><View style={[ui.row, ui.input, { flex: 1, minWidth: 0 }]}><Ionicons name="search" size={20} color={C.muted} /><TextInput value={search} onChangeText={setSearch} placeholder="Search items" placeholderTextColor={C.muted} accessibilityLabel="Search lost and found items" style={{ flex: 1, minWidth: 0, marginLeft: 10, padding: 0, color: C.text, fontSize: 15 }} /></View><View><TouchableOpacity onPress={openStatus} style={[ui.input, { width: 46, height: 46, padding: 0, alignItems: 'center', justifyContent: 'center' }]} accessibilityRole="button" accessibilityLabel={`Open filters. Type: ${type}, status: ${status}`} accessibilityState={{ expanded: statusOpen }}><Ionicons name="options-outline" size={21} color={C.text} /></TouchableOpacity></View></View>
      <View style={[ui.row, { borderWidth: 1, borderColor: C.line, borderRadius: 14, overflow: 'hidden', marginBottom: 22 }]}>{['all', 'lost', 'found'].map(v => <MotionChoice key={v} selected={type === v} activeColor={C.green} inactiveColor={C.bg} onPress={() => setType(v)} accessibilityRole="tab" accessibilityState={{ selected: type === v }} style={{ minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderRadius: 12 }}><Text style={{ color: type === v ? 'white' : C.text, fontWeight: '700', fontSize: 15, textTransform: 'capitalize' }}>{v}</Text></MotionChoice>)}</View>
      <View style={[ui.row, { justifyContent: 'space-between', gap: 12, marginBottom: 14 }]}><Text style={[ui.heading, { color: C.green, fontSize: 20, flexShrink: 1 }]}>{allPosts ? 'Browse posts' : hasFilters ? 'Search results' : 'Recent posts'}</Text>{!showingAll && posts.length > 0 && <TouchableOpacity accessibilityRole="button" onPress={() => router.push('/(dashboard)/all-posts')} hitSlop={8} style={{ paddingVertical: 6 }}><Text style={{ color: C.green, fontWeight: '700', fontSize: 14 }}>View all</Text></TouchableOpacity>}</View>
      {!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" onPress={() => load()} style={[ui.outline, { marginBottom: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>}
    </>}
    renderItem={({ item }) => <FadeIn><PostRow post={item} onPress={() => router.push({ pathname: '/(dashboard)/post/[id]', params: { id: item.id } })} /></FadeIn>}
    ListEmptyComponent={!loading && !error ? <View style={{ flex: 1, minHeight: 260, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 30 }}><View style={{ width: 54, height: 54, borderRadius: 14, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}><Ionicons name={hasFilters ? 'search-outline' : 'file-tray-outline'} size={28} color={C.green} /></View><Text style={[ui.heading, { fontSize: 19, textAlign: 'center' }]}>{hasFilters ? 'No matching posts' : 'No active posts yet'}</Text><Text style={[ui.muted, { textAlign: 'center', lineHeight: 21, marginTop: 7 }]}>{hasFilters ? 'Try a different search or filter.' : 'Lost and found posts will appear here.'}</Text><TouchableOpacity accessibilityRole="button" onPress={() => { if (hasFilters) clearFilters(); else router.navigate('/(dashboard)/create') }} style={[ui.button, { minHeight: 44, marginTop: 20, paddingHorizontal: 26 }]}><Text style={ui.buttonText}>{hasFilters ? 'Clear filters' : 'Create a post'}</Text></TouchableOpacity></View> : null}
    ListEmptyComponentStyle={{ flexGrow: 1 }}
    ListFooterComponent={showingAll && more && posts.length ? <TouchableOpacity disabled={loading} style={[ui.outline, { marginVertical: 12 }]} onPress={() => load(page + 1)}><Text>{loading ? 'Loading…' : 'Load more'}</Text></TouchableOpacity> : loading && !posts.length ? <PostListSkeleton /> : null} />
    <Modal transparent statusBarTranslucent visible={statusOpen} animationType="none" onRequestClose={closeFilters}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#16231b', opacity: sheetProgress.interpolate({ inputRange: [0, 1], outputRange: [0, 0.30] }) }} />
        <Pressable style={{ flex: 1 }} onPress={closeFilters} accessibilityRole="button" accessibilityLabel="Close filters" />
        <Animated.View style={{ backgroundColor: C.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '85%', paddingBottom: Math.max(insets.bottom, 16), transform: [{ translateY: sheetProgress.interpolate({ inputRange: [0, 1], outputRange: [500, 0] }) }] }}>
          <View style={{ alignItems: 'center', paddingTop: 9 }}><View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: C.line }} /></View>
          <View style={[ui.row, { justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 10 }]}>
            <TouchableOpacity onPress={closeFilters} accessibilityRole="button" accessibilityLabel="Close filters" hitSlop={10}><Ionicons name="close" size={24} color={C.text} /></TouchableOpacity>
            <Text style={[ui.heading, { fontSize: 19 }]}>Filters</Text>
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

export default function Feed() { return <FeedScreen /> }
