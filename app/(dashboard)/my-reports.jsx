import { useCallback, useRef, useState } from 'react'
import { FlatList, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { C, ui } from '../../components/AppUI'
import { PostListSkeleton } from '../../components/MotionUI'
import { errorMessage } from '../../lib/errors'
import { reportCategoryLabel } from '../../lib/reportCategories'
import { supabase } from '../../lib/supabase'

const PAGE_SIZE = 30
const statusLabel = { submitted: 'Submitted', in_review: 'In review', resolved: 'Resolved' }
export default function MyReports() {
  const router = useRouter(); const insets = useSafeAreaInsets()
  const [items, setItems] = useState([]); const [reviews, setReviews] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(false)
  const revision = useRef(0)
  const load = useCallback(async (next = 0) => {
    const request = ++revision.current; setLoading(true); setError('')
    try {
      const [{ data, error: err }, reviewResult] = await Promise.all([supabase.rpc('list_my_chat_reports', { p_offset: next * PAGE_SIZE }), supabase.rpc('list_my_handover_reviews')])
      if (err) throw err
      if (reviewResult.error) throw reviewResult.error
      if (request !== revision.current) return
      setItems(previous => next ? [...previous, ...(data || [])] : (data || [])); setReviews(reviewResult.data || []); setPage(next); setMore((data || []).length === PAGE_SIZE)
    } catch (e) { if (request === revision.current) setError(errorMessage(e, 'Could not load your reports. Please try again.')) }
    finally { if (request === revision.current) setLoading(false) }
  }, [])
  useFocusEffect(useCallback(() => { load(); return () => { revision.current++ } }, [load]))
  return <View style={ui.page}><FlatList data={items} keyExtractor={item => item.id} refreshing={loading && items.length > 0 && page === 0} onRefresh={() => load()} contentContainerStyle={[ui.content, { paddingTop: 14, paddingBottom: Math.max(insets.bottom, 24), flexGrow: 1 }]}
    ListHeaderComponent={<><View style={[ui.row, { gap: 8, marginBottom: 18 }]}><TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/profile')} style={{ width: 44, height: 48, marginLeft: -10, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text accessibilityRole="header" style={[ui.title, { fontSize: 24, flex: 1 }]}>My reports</Text></View><Text style={[ui.muted, { lineHeight: 21, marginBottom: 18 }]}>Your response and message reports and handover review requests appear here. Review and replies will be available once moderation tools are set up.</Text>{!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" style={[ui.outline, { marginBottom: 12 }]} onPress={() => load()}><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>}</>}
    renderItem={({ item }) => <View style={[ui.card, { padding: 16, borderRadius: 16, backgroundColor: C.group, borderColor: C.group }]}><View style={[ui.row, { justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }]}><Text style={[ui.heading, { fontSize: 16, flex: 1 }]}>{reportCategoryLabel(item.category)}</Text><Text style={{ color: C.green, fontWeight: '700', fontSize: 12 }}>{statusLabel[item.review_status] || 'Submitted'}</Text></View><Text style={[ui.muted, { marginTop: 6, fontSize: 13 }]}>{item.content_kind === 'message' ? 'Message report' : 'Response report'} · {new Date(item.created_at).toLocaleDateString()}</Text><Text style={{ color: C.text, lineHeight: 21, marginTop: 10 }}>{item.reason}</Text>{item.reply && <View style={{ borderTopWidth: 1, borderTopColor: C.line, marginTop: 14, paddingTop: 12 }}><Text style={{ color: C.green, fontWeight: '700' }}>Moderator response</Text><Text style={{ color: C.text, lineHeight: 21, marginTop: 6 }}>{item.reply}</Text></View>}</View>}
    ListEmptyComponent={loading && !items.length ? <PostListSkeleton variant="request-detail" grouped count={2} /> : !error && !reviews.length ? <View style={{ alignItems: 'center', paddingHorizontal: 20, paddingVertical: 40 }}><View style={{ width: 54, height: 54, borderRadius: 14, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="flag-outline" size={27} color={C.green} /></View><Text style={[ui.heading, { fontSize: 18, marginTop: 16, textAlign: 'center' }]}>No reports yet</Text><Text style={[ui.muted, { marginTop: 8, lineHeight: 21, textAlign: 'center' }]}>Reports and handover review requests will appear here.</Text></View> : null}
    ListFooterComponent={<>{more && items.length > 0 && <TouchableOpacity accessibilityRole="button" disabled={loading} style={[ui.outline, { marginTop: 4 }]} onPress={() => load(page + 1)}><Text style={{ color: C.green, fontWeight: '700' }}>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity>}{reviews.length > 0 && <View style={{ marginTop: 20 }}><Text accessibilityRole="header" style={[ui.heading, { fontSize: 17, marginBottom: 10 }]}>Handover review requests</Text>{reviews.map(review => <View key={review.id} style={[ui.card, { backgroundColor: C.group, borderColor: C.group, borderRadius: 16, padding: 16 }]}><View style={[ui.row, { justifyContent: 'space-between', gap: 8 }]}><Text style={{ color: C.text, fontWeight: '700', flex: 1 }}>Review request</Text><Text style={{ color: C.green, fontWeight: '700', fontSize: 12 }}>{statusLabel[review.status] || 'Submitted'}</Text></View><Text style={{ color: C.text, lineHeight: 21, marginTop: 8 }}>{review.explanation}</Text><Text style={[ui.muted, { marginTop: 8, fontSize: 12 }]}>{new Date(review.created_at).toLocaleDateString()}</Text></View>)}</View>}</>} />
  </View>
}
