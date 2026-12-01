import { errorMessage } from '../../lib/errors'
import { useCallback, useState } from 'react'
import { FlatList, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { PostListSkeleton } from '../../components/MotionUI'
import { C, ui } from '../../components/AppUI'
import { useUser } from '../../hooks/useUser'
import { supabase } from '../../lib/supabase'

const PAGE_SIZE = 30
const nameOf = p => `${p?.first_name || ''} ${p?.last_name || ''}`.trim() || 'CVSU user'

export default function Claims({ onBack }) {
  const router = useRouter(); const insets = useSafeAreaInsets(); const { user } = useUser(); 
  const [claims, setClaims] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(false)
  const load = useCallback(async (next = 0) => {
    setLoading(true); setError('')
    try {
      const { data, error: err } = await supabase.from('post_claims').select('*,posts(id,item,type,status),poster:profiles!post_claims_poster_id_fkey(first_name,last_name),requester:profiles!post_claims_requester_id_fkey(first_name,last_name)').order('created_at', { ascending: false }).order('id', { ascending: false }).range(next * PAGE_SIZE, (next + 1) * PAGE_SIZE - 1)
      if (err) throw err
      setClaims(prev => next ? [...prev, ...data] : data); setPage(next); setMore(data.length === PAGE_SIZE)
    } catch (e) { setError(errorMessage(e, 'Could not load requests. Please try again.')) } finally { setLoading(false) }
  }, [])
  useFocusEffect(useCallback(() => { load() }, [load]))
  return <View style={ui.page}><FlatList data={claims} keyExtractor={item => item.id} contentContainerStyle={[ui.content, { paddingTop: insets.top + 14, flexGrow: 1 }]} refreshing={loading && page === 0} onRefresh={() => load()}
    ListHeaderComponent={<><View style={[ui.row, { justifyContent: 'space-between', marginBottom: 18 }]}><TouchableOpacity onPress={onBack || (() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/profile'))} accessibilityRole="button" accessibilityLabel="Back" hitSlop={10}><Ionicons name="chevron-back" size={23} color={C.text} /></TouchableOpacity><Text style={[ui.heading, { fontSize: 19 }]}>Requests & handovers</Text><View style={{ width: 23 }} /></View><Text style={[ui.muted, { lineHeight: 20, marginBottom: 16 }]}>Review requests and confirm after the item has been handed over.</Text>{!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" onPress={() => load()} style={[ui.outline, { marginBottom: 12 }]}><Text style={{ color: C.green, fontWeight: "700" }}>Try again</Text></TouchableOpacity></View>}</>}
    renderItem={({ item }) => { const own = item.poster_id === user.id; const post = item.posts; const other = own ? item.requester : item.poster; return <TouchableOpacity accessibilityRole="button" accessibilityLabel={`View request for ${post?.item || 'post'}`} onPress={() => router.push({ pathname: '/(dashboard)/request/[id]', params: { id: item.id } })} style={[ui.card, { padding: 14 }]}><View style={[ui.row, { justifyContent: 'space-between', gap: 10 }]}><View style={{ flex: 1 }}><Text style={[ui.heading, { fontSize: 17 }]}>{post?.item || 'Post'}</Text><Text style={[ui.muted, { marginTop: 4 }]}>{own ? 'Request from' : 'Request to'} {nameOf(other)}</Text></View><Ionicons name="chevron-forward" size={20} color={C.muted} /></View><Text style={{ color: C.green, fontWeight: '700', marginTop: 12, textTransform: 'capitalize' }}>{item.status === 'completed' ? 'Returned' : item.status}</Text><Text numberOfLines={2} style={{ color: C.text, marginTop: 8, lineHeight: 20 }}>{item.details}</Text><Text style={[ui.muted, { fontSize: 12, marginTop: 8 }]}>{new Date(item.created_at).toLocaleString()}</Text></TouchableOpacity> }}
    ListEmptyComponent={!loading && !error ? <Text style={[ui.muted, { textAlign: 'center', marginTop: 24 }]}>No requests yet. Responses to your posts and requests you send will appear here.</Text> : null}
    ListFooterComponent={more ? <TouchableOpacity disabled={loading} style={[ui.outline, { marginTop: 8 }]} onPress={() => load(page + 1)}><Text>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : loading && !claims.length ? <PostListSkeleton claims /> : null} />

  </View>
}
