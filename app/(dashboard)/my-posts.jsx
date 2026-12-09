import { errorMessage } from '../../lib/errors'
import { useCallback, useRef, useState } from 'react'
import { Pressable, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { FlatList } from 'react-native'
import { PostListSkeleton } from '../../components/MotionUI'
import { C, PostRow, ui } from '../../components/AppUI'
import { listPosts } from '../../lib/data'
import { useIsAdmin } from '../../hooks/useIsAdmin'
import { useUser } from '../../hooks/useUser'

export default function MyPosts({ onBack, onClaims, history = false }) {
  const router = useRouter(); const insets = useSafeAreaInsets(); const { user, postsVersion } = useUser(); const { isAdmin } = useIsAdmin()
  const [posts, setPosts] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(false)
  const requestId = useRef(0)
  const load = useCallback(async (next = 0) => {
    const request = ++requestId.current; setLoading(true); setError('')
    try { const rows = await listPosts({ userId: user.id, status: history ? 'returned' : 'active', orderBy: history ? 'updated_at' : 'created_at', page: next }); if (request !== requestId.current) return; setPosts(prev => next ? [...prev, ...rows] : rows); setPage(next); setMore(rows.length === 20) }
    catch (e) { if (request === requestId.current) setError(errorMessage(e, 'Could not load your posts. Please try again.')) } finally { if (request === requestId.current) setLoading(false) }
  }, [user?.id, history])
  useFocusEffect(useCallback(() => { if (user?.id) load() }, [load, user?.id, postsVersion]))
  return <View style={ui.page}><FlatList data={posts} keyExtractor={p => p.id} contentContainerStyle={[ui.content, { paddingTop: 14, paddingBottom: Math.max(insets.bottom, 24), flexGrow: 1 }]} onRefresh={() => load()} refreshing={loading && page === 0 && posts.length > 0}
    ListHeaderComponent={<><View style={[ui.row, { marginBottom: 18, gap: 8 }]}><TouchableOpacity onPress={onBack || (() => router.canGoBack() ? router.back() : router.replace(history ? '/(dashboard)/my-posts' : '/(dashboard)/profile'))} accessibilityRole="button" accessibilityLabel="Back" style={{ width: 44, height: 48, marginLeft: -10, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text accessibilityRole="header" style={[ui.title, { flex: 1, fontSize: 24 }]}>{history ? 'Post archive' : 'My posts'}</Text>{!history && <Pressable accessibilityRole="button" accessibilityLabel="View post archive" onPress={() => router.push('/(dashboard)/post-archive')} android_ripple={{ color: '#20573324', borderless: false }} style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? '#20573314' : 'transparent' })}><MaterialCommunityIcons name="archive-outline" size={24} color={C.green} /></Pressable>}</View><Text style={[ui.muted, { lineHeight: 21, marginBottom: 22 }]}>{history ? 'Your returned posts are kept here.' : 'Keep track of the lost and found items you’ve shared.'}</Text><Text accessibilityRole="header" style={[ui.heading, { fontSize: 17, marginBottom: 12 }]}>{history ? 'Returned posts' : 'Active posts'}</Text>{!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" onPress={() => load()} style={[ui.outline, { marginBottom: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>}</>}
    renderItem={({ item }) => <PostRow post={item} cardStyle={{ backgroundColor: C.group, borderColor: C.group, borderRadius: 16, padding: 10 }} onPress={() => router.push({ pathname: '/(dashboard)/post/[id]', params: { id: item.id } })} />}
    ListEmptyComponent={loading ? <PostListSkeleton grouped /> : !error ? <View style={{ flex: 1, minHeight: 260, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 30 }}><View style={{ width: 54, height: 54, borderRadius: 14, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}><Ionicons name={history ? 'archive-outline' : 'file-tray-outline'} size={28} color={C.green} /></View><Text style={[ui.heading, { fontSize: 19, textAlign: 'center' }]}>{history ? 'No archived posts yet' : 'No active posts yet'}</Text><Text style={[ui.muted, { textAlign: 'center', lineHeight: 21, marginTop: 8 }]}>{history ? 'Returned posts will appear here.' : 'Your active lost and found posts will appear here.'}</Text>{!history && <TouchableOpacity accessibilityRole="button" onPress={() => router.navigate(isAdmin ? '/(dashboard)/create-post' : '/(dashboard)/create-post')} style={[ui.button, { marginTop: 20, paddingHorizontal: 24 }]}><Text style={ui.buttonText}>Create a post</Text></TouchableOpacity>}</View> : null}
    ListFooterComponent={more && posts.length > 0 ? <TouchableOpacity accessibilityRole="button" style={[ui.outline, { marginTop: 4, marginBottom: 16 }]} disabled={loading} onPress={() => load(page + 1)}><Text style={{ color: C.green, fontWeight: '700' }}>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : null} />
  </View>
}
