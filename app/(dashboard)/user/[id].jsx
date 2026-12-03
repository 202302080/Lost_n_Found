import { useCallback, useState } from 'react'
import { FlatList, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { Avatar } from '../../../components/AccountUI'
import { C, PostRow, ui } from '../../../components/AppUI'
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
  return <View style={ui.page}><FlatList key={`member-${columns}`} numColumns={columns} columnWrapperStyle={columns > 1 ? { gap } : undefined} data={posts} keyExtractor={post => post.id} style={{ flex: 1 }} contentContainerStyle={[ui.content, { paddingTop: 14, paddingBottom: Math.max(insets.bottom, 20), flexGrow: 1 }, contentStyle]}
    ListHeaderComponent={<><View style={[ui.row, { gap: 8, marginBottom: 18 }]}><TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/feed')} accessibilityRole="button" accessibilityLabel="Back" style={{ width: 44, height: 48, marginLeft: -10, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text accessibilityRole="header" style={[ui.title, { fontSize: 24, flexShrink: 1 }]}>Member profile</Text></View>{profile && <View style={{ alignItems: 'center', paddingTop: 6, paddingBottom: 8, marginBottom: 24 }}><Avatar uri={profile.avatar} size={96} /><Text style={[ui.heading, { marginTop: 16, textAlign: 'center' }]}>{profile.name}</Text><Text style={[ui.muted, { marginTop: 4, textAlign: 'center' }]}>CVSU community</Text></View>}{!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity style={[ui.outline, { marginBottom: 16 }]} onPress={() => load(0)} accessibilityRole="button"><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>}{profile && <Text accessibilityRole="header" style={[ui.heading, { fontSize: 17, marginBottom: 12 }]}>Active posts</Text>}</>}
    renderItem={({ item }) => { const row = <PostRow post={item} cardStyle={{ backgroundColor: C.group, borderColor: C.group, borderRadius: 16, padding: 10 }} onPress={() => router.push({ pathname: '/(dashboard)/post/[id]', params: { id: item.id } })} />; return columns > 1 ? <View style={{ width: cellWidth }}>{row}</View> : row }}
    ListEmptyComponent={loading && !profile ? <ProfileSkeleton grouped columns={columns} /> : loading ? <PostListSkeleton count={2} grouped columns={columns} /> : !error && profile ? <View style={{ alignItems: 'center', paddingHorizontal: 20, paddingVertical: 36 }}><View style={{ width: 54, height: 54, borderRadius: 14, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}><Ionicons name="file-tray-outline" size={28} color={C.green} /></View><Text style={[ui.heading, { fontSize: 19, textAlign: 'center' }]}>No active posts yet</Text><Text style={[ui.muted, { textAlign: 'center', lineHeight: 21, marginTop: 8 }]}>This member’s active lost and found posts will appear here.</Text></View> : null}
    ListFooterComponent={more && posts.length > 0 ? <TouchableOpacity style={[ui.outline, { marginVertical: 12 }]} disabled={loading} onPress={() => load(page + 1)} accessibilityRole="button"><Text style={{ color: C.green, fontWeight: '700' }}>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : null} />
  </View>
}
