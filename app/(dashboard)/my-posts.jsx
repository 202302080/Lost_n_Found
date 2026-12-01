import { errorMessage } from '../../lib/errors'
import { useCallback, useRef, useState } from 'react'
import { Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { FlatList } from 'react-native'
import { PostListSkeleton } from '../../components/MotionUI'
import { C, PostRow, ui } from '../../components/AppUI'
import { listPosts } from '../../lib/data'
import { useUser } from '../../hooks/useUser'
import { supabase } from '../../lib/supabase'
import { useToast } from '../../components/Toast'

export default function MyPosts({ onBack, onClaims, history = false }) {
  const router = useRouter(); const insets = useSafeAreaInsets(); const { user, postsVersion, notifyPostsChanged } = useUser(); const toast = useToast()
  const [posts, setPosts] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(false); const [busy, setBusy] = useState(null)
  const requestId = useRef(0)
  const load = useCallback(async (next = 0) => {
    const request = ++requestId.current; setLoading(true); setError('')
    try { const rows = await listPosts({ userId: user.id, status: history ? 'returned' : 'active', orderBy: history ? 'updated_at' : 'created_at', page: next }); if (request !== requestId.current) return; setPosts(prev => next ? [...prev, ...rows] : rows); setPage(next); setMore(rows.length === 20) }
    catch (e) { if (request === requestId.current) setError(errorMessage(e, 'Could not load your posts. Please try again.')) } finally { if (request === requestId.current) setLoading(false) }
  }, [user?.id, history])
  useFocusEffect(useCallback(() => { if (user?.id) load() }, [load, user?.id, postsVersion]))
  async function toggle(post) {
    setBusy(post.id); setError('')
    try { const { error: err } = await supabase.rpc('reopen_returned_post', { p_post_id: post.id }); if (err) throw err; setPosts(prev => prev.filter(p => p.id !== post.id)); notifyPostsChanged(); toast('Post reopened.') }
    catch (e) { const message = errorMessage(e, 'Could not update post. Please try again.'); setError(message); toast(message, 'error') } finally { setBusy(null) }
  }
  return <View style={ui.page}><FlatList data={posts} keyExtractor={p => p.id} contentContainerStyle={[ui.content, { paddingTop: insets.top + 14, flexGrow: 1 }]} onRefresh={() => load()} refreshing={loading && page === 0}
    ListHeaderComponent={<><View style={[ui.row, { marginBottom: 18, gap: 12 }]}><TouchableOpacity onPress={onBack || (() => router.canGoBack() ? router.back() : router.replace(history ? '/(dashboard)/my-posts' : '/(dashboard)/profile'))} accessibilityRole="button" accessibilityLabel="Back" hitSlop={10}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text style={[ui.heading, { flex: 1 }]}>{history ? 'Post history' : 'My posts'}</Text>{!history && <TouchableOpacity accessibilityRole="button" accessibilityLabel="View post history" onPress={() => router.push('/(dashboard)/post-history')} style={[ui.row, { gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.card }]}><Ionicons name="time-outline" size={19} color={C.green} /><Text style={{ color: C.green, fontWeight: '700' }}>History</Text></TouchableOpacity>}</View>{!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" onPress={() => load()} style={[ui.outline, { marginBottom: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>}</>}
    renderItem={({ item }) => <PostRow post={item} onPress={() => router.push({ pathname: '/(dashboard)/post/[id]', params: { id: item.id } })}><View style={[ui.row, { gap: 8, marginTop: 12 }]}>{history ? <TouchableOpacity disabled={busy === item.id} accessibilityRole="button" accessibilityLabel={`Reopen ${item.item}`} style={[ui.outline, { flex: 1, opacity: busy === item.id ? 0.6 : 1 }]} onPress={() => toggle(item)}><Text style={{ color: C.green, fontWeight: '700' }}>{busy === item.id ? 'Reopening...' : 'Reopen post'}</Text></TouchableOpacity> : <><TouchableOpacity style={[ui.outline, { flex: 1 }]} onPress={() => router.push({ pathname: '/(dashboard)/edit/[id]', params: { id: item.id } })}><Text style={{ color: C.text, fontWeight: '600' }}>Edit post</Text></TouchableOpacity><TouchableOpacity style={[ui.button, { flex: 1 }]} onPress={() => onClaims ? onClaims() : router.push('/(dashboard)/claims')}><Text style={ui.buttonText}>View requests</Text></TouchableOpacity></>}</View></PostRow>}
    ListEmptyComponent={!loading && !error ? <View style={{ alignItems: 'center', paddingHorizontal: 20, paddingVertical: 54 }}><Ionicons name={history ? 'time-outline' : 'file-tray-outline'} size={32} color={C.green} /><Text style={[ui.heading, { fontSize: 18, textAlign: 'center', marginTop: 14 }]}>{history ? 'No post history yet' : 'No active posts yet'}</Text><Text style={[ui.muted, { textAlign: 'center', lineHeight: 21, marginTop: 8 }]}>{history ? 'Returned posts will appear here.' : 'Your active lost and found posts will appear here.'}</Text>{!history && <TouchableOpacity accessibilityRole="button" onPress={() => router.navigate('/(dashboard)/create')} style={[ui.button, { marginTop: 20, paddingHorizontal: 24 }]}><Text style={ui.buttonText}>Create a post</Text></TouchableOpacity>}</View> : null}
    ListFooterComponent={<>{more && <TouchableOpacity style={[ui.outline, { marginBottom: 16 }]} disabled={loading} onPress={() => load(page + 1)}><Text>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity>}{loading && !posts.length && <PostListSkeleton />}</>} />
  </View>
}
