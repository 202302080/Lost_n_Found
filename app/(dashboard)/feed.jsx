import { errorMessage } from '../../lib/errors'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, FlatList, Image, Keyboard, Modal, Platform, Pressable, RefreshControl, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { C, PostRow, ui } from '../../components/AppUI'
import { FadeIn, MotionChoice, PostListSkeleton } from '../../components/MotionUI'
import { listPosts } from '../../lib/data'
import { useUser } from '../../hooks/useUser'

const PAGE_SIZE = 20
export default function Feed() {
  const router = useRouter(); const insets = useSafeAreaInsets(); const { user, postsVersion } = useUser()
  const [posts, setPosts] = useState([]); const [type, setType] = useState('all'); const [status, setStatus] = useState('active')
  const [statusOpen, setStatusOpen] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0 })
  const filterRef = useRef(null)
  const { width: windowWidth } = useWindowDimensions()
  function openStatus() {
    Keyboard.dismiss()
    filterRef.current?.measureInWindow((x, y, width, height) => {
      setMenuPosition({ top: y + height + (Platform.OS === 'android' ? insets.top : 0) + 6, left: Math.max(8, Math.min(x + width - 190, windowWidth - 198)) })
      setStatusOpen(true)
    })
  }
  const [avatarFailed, setAvatarFailed] = useState(false)
  const displayName = [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() || 'CVSU user'
  useEffect(() => { setAvatarFailed(false) }, [user?.profilePic])
  const [search, setSearch] = useState(''); const [query, setQuery] = useState(''); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(true)
  const hasFilters = Boolean(search.trim()) || type !== 'all' || status !== 'active'
  const showingAll = showAll || hasFilters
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
  }
  const load = useCallback(async (next = 0) => {
    const request = ++requestId.current; setLoading(true); setError('')
    try { const rows = await listPosts({ type: type === 'all' ? undefined : type, status: status === 'all' ? undefined : status, search: query, page: next, pageSize: PAGE_SIZE }); if (request !== requestId.current) return; setPosts(prev => next ? [...prev, ...rows] : rows); setPage(next); setMore(rows.length === PAGE_SIZE) }
    catch (e) { if (request === requestId.current) setError(errorMessage(e, 'Could not load posts. Please try again.')) } finally { if (request === requestId.current) setLoading(false) }
  }, [type, status, query])
  useFocusEffect(useCallback(() => { load(0) }, [load, postsVersion]))
  return <View style={ui.page}><FlatList data={visiblePosts} keyExtractor={item => item.id} style={{ flex: 1 }} contentContainerStyle={[ui.content, { paddingTop: insets.top + 14, flexGrow: 1 }]} refreshControl={<RefreshControl refreshing={loading && page === 0} onRefresh={() => load(0)} />} keyboardShouldPersistTaps="handled"
    ListHeaderComponent={<>
      <View style={[ui.row, { marginBottom: 22, gap: 14, minHeight: 56 }]}>
        <View style={{ flex: 1, minWidth: 0 }}><Text style={{ color: C.muted, fontSize: 15 }}>{greeting}</Text><Text style={[ui.title, { fontSize: windowWidth < 350 ? 21 : 24, marginTop: 3 }]} numberOfLines={2}>{displayName}</Text></View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Open profile" onPress={() => router.navigate('/(dashboard)/profile')} style={{ width: 54, height: 54, borderRadius: 27, overflow: 'hidden', backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center' }}>{user?.profilePic && !avatarFailed ? <Image source={{ uri: user.profilePic }} style={{ width: '100%', height: '100%' }} onError={() => setAvatarFailed(true)} /> : <Ionicons name="person" size={26} color={C.green} />}</TouchableOpacity>
      </View>
      <View style={[ui.row, { gap: 10, marginBottom: 14 }]}><View style={[ui.row, ui.input, { flex: 1, minWidth: 0 }]}><Ionicons name="search" size={20} color={C.muted} /><TextInput value={search} onChangeText={setSearch} placeholder="Search items" placeholderTextColor={C.muted} accessibilityLabel="Search lost and found items" style={{ flex: 1, minWidth: 0, marginLeft: 10, padding: 0, color: C.text, fontSize: 15 }} /></View><View ref={filterRef} collapsable={false}><TouchableOpacity onPress={openStatus} style={[ui.input, { width: 46, height: 46, padding: 0, alignItems: 'center', justifyContent: 'center' }]} accessibilityRole="button" accessibilityLabel={`Filter by status: ${status}`} accessibilityState={{ expanded: statusOpen }}><Ionicons name="options-outline" size={21} color={C.text} /></TouchableOpacity></View></View>
      <View style={[ui.row, { borderWidth: 1, borderColor: C.line, borderRadius: 14, overflow: 'hidden', marginBottom: 22 }]}>{['all', 'lost', 'found'].map(v => <MotionChoice key={v} selected={type === v} activeColor={C.green} inactiveColor={C.bg} onPress={() => setType(v)} accessibilityRole="tab" accessibilityState={{ selected: type === v }} style={{ minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderRadius: 12 }}><Text style={{ color: type === v ? 'white' : C.text, fontWeight: '700', fontSize: 15, textTransform: 'capitalize' }}>{v}</Text></MotionChoice>)}</View>
      <View style={[ui.row, { justifyContent: 'space-between', gap: 12, marginBottom: 14 }]}><Text style={[ui.heading, { color: C.green, fontSize: 20, flexShrink: 1 }]}>{showingAll ? 'All posts' : 'Recent posts'}</Text>{!showingAll && posts.length > 0 && <TouchableOpacity accessibilityRole="button" onPress={() => setShowAll(true)} hitSlop={8} style={{ paddingVertical: 6 }}><Text style={{ color: C.green, fontWeight: '700', fontSize: 14 }}>View all</Text></TouchableOpacity>}</View>
      {!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" onPress={() => load()} style={[ui.outline, { marginBottom: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>}
    </>}
    renderItem={({ item }) => <FadeIn><PostRow post={item} onPress={() => router.push({ pathname: '/(dashboard)/post/[id]', params: { id: item.id } })} /></FadeIn>}
    ListEmptyComponent={!loading && !error ? <View style={{ flex: 1, minHeight: 260, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 30 }}><View style={{ width: 54, height: 54, borderRadius: 14, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}><Ionicons name={hasFilters ? 'search-outline' : 'file-tray-outline'} size={28} color={C.green} /></View><Text style={[ui.heading, { fontSize: 19, textAlign: 'center' }]}>{hasFilters ? 'No matching posts' : 'No active posts yet'}</Text><Text style={[ui.muted, { textAlign: 'center', lineHeight: 21, marginTop: 7 }]}>{hasFilters ? 'Try a different search or filter.' : 'Lost and found posts will appear here.'}</Text><TouchableOpacity accessibilityRole="button" onPress={() => { if (hasFilters) clearFilters(); else router.navigate('/(dashboard)/create') }} style={[ui.button, { minHeight: 44, marginTop: 20, paddingHorizontal: 26 }]}><Text style={ui.buttonText}>{hasFilters ? 'Clear filters' : 'Create a post'}</Text></TouchableOpacity></View> : null}
    ListEmptyComponentStyle={{ flexGrow: 1 }}
    ListFooterComponent={showingAll && more && posts.length ? <TouchableOpacity disabled={loading} style={[ui.outline, { marginVertical: 12 }]} onPress={() => load(page + 1)}><Text>{loading ? 'Loading…' : 'Load more'}</Text></TouchableOpacity> : loading && !posts.length ? <PostListSkeleton /> : null} />
    <Modal transparent statusBarTranslucent visible={statusOpen} animationType="fade" onRequestClose={() => setStatusOpen(false)}><View style={{ flex: 1 }}><Pressable style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} onPress={() => setStatusOpen(false)} accessibilityLabel="Close status filter" /><View style={{ position: 'absolute', top: menuPosition.top, left: menuPosition.left, width: 190, backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.line, paddingHorizontal: 12, elevation: 6, shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } }}>{['active', 'returned', 'all'].map((value, index) => <TouchableOpacity key={value} accessibilityRole="radio" accessibilityState={{ checked: status === value }} onPress={() => { setStatus(value); setStatusOpen(false) }} style={[ui.row, { justifyContent: 'space-between', minHeight: 48, borderBottomWidth: index < 2 ? 1 : 0, borderBottomColor: C.line }]}><Text style={{ color: C.text, fontSize: 15 }}>{value === 'all' ? 'All statuses' : value === 'active' ? 'Active' : 'Returned'}</Text>{status === value && <Ionicons name="checkmark" size={20} color={C.green} />}</TouchableOpacity>)}</View></View></Modal>
  </View>
}
