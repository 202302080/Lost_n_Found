import { useCallback, useRef, useState } from 'react'
import { FlatList, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { C, EmptyState, ui } from '../../components/AppUI'
import { PageHeader } from '../../components/AccountUI'
import { PostListSkeleton } from '../../components/MotionUI'
import { caseSourceLabel, caseStatusLabel } from '../../lib/admin'
import { errorMessage } from '../../lib/errors'
import { reportCategoryLabel } from '../../lib/reportCategories'
import { supabase } from '../../lib/supabase'

const PAGE_SIZE = 30

export default function MyReports() {
  const router = useRouter(); const insets = useSafeAreaInsets()
  const [items, setItems] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(false)
  const revision = useRef(0)
  const load = useCallback(async (next = 0) => {
    const request = ++revision.current; setLoading(true); setError('')
    try {
      const { data, error: err } = await supabase.rpc('list_my_reports', { p_offset: next * PAGE_SIZE })
      if (err) throw err
      if (request !== revision.current) return
      setItems(previous => next ? [...previous, ...(data || [])] : (data || [])); setPage(next); setMore((data || []).length === PAGE_SIZE)
    } catch (e) { if (request === revision.current) setError(errorMessage(e, 'Could not load your reports. Please try again.')) }
    finally { if (request === revision.current) setLoading(false) }
  }, [])
  useFocusEffect(useCallback(() => { load(); return () => { revision.current++ } }, [load]))
  const goBack = () => router.canGoBack() ? router.back() : router.replace('/(dashboard)/profile')
  return <View style={ui.page}><FlatList data={items} keyExtractor={item => item.id} refreshing={loading && items.length > 0 && page === 0} onRefresh={() => load()} contentContainerStyle={[ui.content, { paddingTop: 0, paddingBottom: Math.max(insets.bottom, 24), flexGrow: 1 }]}
    ListHeaderComponent={<><PageHeader title="My reports" onBack={goBack} /><Text style={[ui.muted, { lineHeight: 21, marginBottom: 16 }]}>Reports and handover review requests you submitted appear here.</Text>{!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" style={[ui.outline, { marginBottom: 12 }]} onPress={() => load()}><Text style={{ color: C.green, fontWeight: '600' }}>Try again</Text></TouchableOpacity></View>}</>}
    renderItem={({ item }) => {
      const title = item.subject || caseSourceLabel[item.source_kind] || 'Report'
      const category = item.source_kind === 'chat_report' && item.category ? reportCategoryLabel(item.category) : null
      return <View style={[ui.card, { padding: 15 }]}>
        <View style={[ui.row, { justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }]}><Text style={[ui.heading, { fontSize: 16, flex: 1 }]}>{title}</Text><Text style={{ color: C.green, fontWeight: '600', fontSize: 12 }}>{caseStatusLabel[item.status] || 'Submitted'}</Text></View>
        <Text style={[ui.muted, { marginTop: 6, fontSize: 13 }]}>{caseSourceLabel[item.source_kind] || 'Report'}{category ? ` · ${category}` : ''} · {new Date(item.created_at).toLocaleDateString()}</Text>
        <Text style={{ color: C.text, lineHeight: 21, marginTop: 10 }}>{item.reason}</Text>
        {!!item.reply && <View style={{ borderTopWidth: 1, borderTopColor: C.line, marginTop: 14, paddingTop: 12 }}><Text style={{ color: C.green, fontWeight: '600' }}>Administrator reply</Text><Text style={{ color: C.text, lineHeight: 21, marginTop: 6 }}>{item.reply}</Text>{item.replied_at && <Text style={[ui.muted, { fontSize: 12, marginTop: 4 }]}>{new Date(item.replied_at).toLocaleString()}</Text>}</View>}
        {!!item.claim_id && <TouchableOpacity accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/request/[id]', params: { id: item.claim_id } })} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', marginTop: 4 }}><Text style={{ color: C.green, fontWeight: '600' }}>View request</Text></TouchableOpacity>}
      </View>
    }}
    ListEmptyComponent={loading && !items.length ? <PostListSkeleton variant="request-detail" count={2} /> : !error ? <EmptyState icon="flag-outline" title="No reports yet" description="Reports and handover review requests will appear here." /> : null}
    ListFooterComponent={more && items.length > 0 ? <TouchableOpacity accessibilityRole="button" disabled={loading} style={[ui.outline, { marginTop: 4 }]} onPress={() => load(page + 1)}><Text style={{ color: C.green, fontWeight: '700' }}>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : null} />
  </View>
}
