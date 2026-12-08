import { useCallback, useState } from 'react'
import { FlatList, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { Avatar, PageHeader } from '../../../components/AccountUI'
import { C, EmptyState, PostRow, ui } from '../../../components/AppUI'
import { PostListSkeleton, ProfileSkeleton } from '../../../components/MotionUI'
import { imageUrl, listPosts } from '../../../lib/data'
import { errorMessage } from '../../../lib/errors'
import { supabase } from '../../../lib/supabase'
import { useTabletLayout } from '../../../lib/tabletLayout'

const PAGE_SIZE = 20
export default function MemberProfile() {
  const { id } = useLocalSearchParams(); const router = useRouter(); const insets = useSafeAreaInsets()
  // Tablets show the member's posts in a grid; phones keep the list.
  const { columns, gap, cellWidth, contentStyle } = useTabletLayout()
  const [profile, setProfile] = useState(null); const [posts, setPosts] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(false)
  const load = useCallback(async (next = 0) => {
    if (typeof id !== 'string') { setError('This profile is unavailable.'); setLoading(false); return }
    setLoading(true); setError('')
    try {
      const [{ data, error: profileError }, rows] = await Promise.all([supabase.from('profiles').select('first_name,last_name,avatar_path').eq('id', id).maybeSingle(), listPosts({ userId: id, status: 'active', page: next, pageSize: PAGE_SIZE })])
      if (profileError) throw profileError
      if (!data) throw new Error('This profile is unavailable.')
      const avatar = await imageUrl('avatars', data.avatar_path)
      setProfile({ name: `${data.first_name || ''} ${data.last_name || ''}`.trim() || 'CVSU user', avatar })
      setPosts(previous => next ? [...previous, ...rows] : rows); setPage(next); setMore(rows.length === PAGE_SIZE)
    } catch (e) { setError(errorMessage(e, e.message === 'This profile is unavailable.' ? e.message : 'Could not load this profile. Please try again.')) }
    finally { setLoading(false) }
  }, [id])
  useFocusEffect(useCallback(() => { load(0) }, [load]))
  return <View style={ui.page}><FlatList key={`member-${columns}`} numColumns={columns} columnWrapperStyle={columns > 1 ? { gap } : undefined} data={posts} keyExtractor={post => post.id} style={{ flex: 1 }} contentContainerStyle={[ui.content, { paddingTop: 0, paddingBottom: Math.max(insets.bottom, 20), flexGrow: 1 }, contentStyle]}
    ListHeaderComponent={<><PageHeader title="Member profile" onBack={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/feed')} />{profile && <View style={{ alignItems: 'center', paddingTop: 6, paddingBottom: 8, marginBottom: 24 }}><Avatar uri={profile.avatar} size={96} /><Text style={[ui.heading, { marginTop: 16, textAlign: 'center' }]}>{profile.name}</Text></View>}{!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity style={[ui.outline, { marginBottom: 16 }]} onPress={() => load(0)} accessibilityRole="button"><Text style={{ color: C.green, fontWeight: '600' }}>Try again</Text></TouchableOpacity></View>}{profile && <Text accessibilityRole="header" style={[ui.heading, { fontSize: 17, marginBottom: 12 }]}>Active posts</Text>}</>}
    renderItem={({ item }) => { const row = <PostRow post={item} onPress={() => router.push({ pathname: '/(dashboard)/post/[id]', params: { id: item.id } })} />; return columns > 1 ? <View style={{ width: cellWidth }}>{row}</View> : row }}
    ListEmptyComponent={loading && !profile ? <ProfileSkeleton columns={columns} /> : loading ? <PostListSkeleton count={2} columns={columns} /> : !error && profile ? <EmptyState icon="file-tray-outline" title="No active posts yet" description="This member’s active lost and found posts will appear here." /> : null}
    ListFooterComponent={more && posts.length > 0 ? <TouchableOpacity style={[ui.outline, { marginVertical: 12 }]} disabled={loading} onPress={() => load(page + 1)} accessibilityRole="button"><Text style={{ color: C.green, fontWeight: '700' }}>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : null} />
  </View>
}
