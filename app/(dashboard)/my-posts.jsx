import { errorMessage } from '../../lib/errors'
import { useCallback, useState } from 'react'
import { ActivityIndicator, Image, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { FlatList } from 'react-native'
import { PostListSkeleton } from '../../components/MotionUI'
import { C, PostRow, ui } from '../../components/AppUI'
import { DEFAULT_AVATAR, listPosts } from '../../lib/data'
import { useUser } from '../../hooks/useUser'
import { supabase } from '../../lib/supabase'
import { useToast } from '../../components/Toast'

export default function MyPosts({ onBack, onClaims }) {
  const router = useRouter(); const insets = useSafeAreaInsets(); const { user, postsVersion, notifyPostsChanged } = useUser(); const toast = useToast()
  const [posts, setPosts] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(false); const [busy, setBusy] = useState(null)
  const load = useCallback(async (next = 0) => {
    setLoading(true); setError('')
    try { const rows = await listPosts({ userId: user.id, page: next }); setPosts(prev => next ? [...prev, ...rows] : rows); setPage(next); setMore(rows.length === 20) }
    catch (e) { setError(errorMessage(e, 'Could not load your posts. Please try again.')) } finally { setLoading(false) }
  }, [user?.id])
  useFocusEffect(useCallback(() => { if (user?.id) load() }, [load, user?.id, postsVersion]))
  async function toggle(post) {
    setBusy(post.id); setError('')
    try { const status = 'active'; const { error: err } = await supabase.rpc('reopen_returned_post', { p_post_id: post.id }); if (err) throw err; setPosts(prev => prev.map(p => p.id === post.id ? { ...p, status } : p)); notifyPostsChanged(); toast('Post reopened.') }
    catch (e) { const message = errorMessage(e, 'Could not update post. Please try again.'); setError(message); toast(message, 'error') } finally { setBusy(null) }
  }
  return <View style={ui.page}><FlatList data={posts} keyExtractor={p => p.id} contentContainerStyle={[ui.content, { paddingTop: insets.top + 14, flexGrow: 1 }]} onRefresh={() => load()} refreshing={loading && page === 0}
    ListHeaderComponent={<><View style={[ui.row, { marginBottom: 18, gap: 12 }]}><TouchableOpacity onPress={onBack || (() => router.replace('/(dashboard)/profile'))} accessibilityLabel="Back"><Ionicons name="arrow-back" size={24} color={C.text} /></TouchableOpacity><Text style={ui.heading}>My posts</Text></View>{!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" onPress={() => load()} style={[ui.outline, { marginBottom: 12 }]}><Text style={{ color: C.green, fontWeight: "700" }}>Try again</Text></TouchableOpacity></View>}</>}
    renderItem={({ item }) => <PostRow post={item} onPress={() => router.push({ pathname: '/(dashboard)/post/[id]', params: { id: item.id } })}><View style={[ui.row, { gap: 8, marginTop: 12 }]}><TouchableOpacity style={[ui.outline, { flex: 1 }]} onPress={() => router.push({ pathname: '/(dashboard)/edit/[id]', params: { id: item.id } })}><Text style={{ color: C.text, fontWeight: '600' }}>Edit post</Text></TouchableOpacity><TouchableOpacity disabled={busy === item.id} style={[ui.button, { flex: 1 }]} onPress={() => item.status === 'returned' ? toggle(item) : onClaims ? onClaims() : router.push('/(dashboard)/claims')}><Text style={ui.buttonText}>{item.status === 'returned' ? 'Reopen' : 'View requests'}</Text></TouchableOpacity></View></PostRow>}
    ListEmptyComponent={!loading && !error ? <Text style={[ui.muted, { textAlign: 'center', marginVertical: 24 }]}>Your posts will appear here.</Text> : null}
    ListFooterComponent={<>{more && <TouchableOpacity style={[ui.outline, { marginBottom: 16 }]} disabled={loading} onPress={() => load(page + 1)}><Text>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity>}{loading && !posts.length && <PostListSkeleton />}<View style={[ui.card, ui.row, { backgroundColor: C.sage, borderColor: C.sage, marginTop: 16, padding: 16, alignItems: 'flex-start', gap: 12 }]}><Ionicons name="shield-checkmark-outline" size={26} color={C.green} /><View style={{ flex: 1 }}><Text style={{ color: C.text, fontWeight: '700' }}>Claim safely</Text><Text style={[ui.muted, { marginTop: 4, lineHeight: 19 }]}>Ask the claimant to describe the item before handover.</Text></View></View></>} />
  </View>
}
