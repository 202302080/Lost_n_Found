import { useCallback, useEffect, useRef, useState } from 'react'
import { FlatList, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { Avatar, PageHeader } from '../AccountUI'
import { AdminRoleBadge, RestrictionBadge, VerificationBadge } from './AdminBadges'
import { C, ui } from '../AppUI'
import { PostListSkeleton } from '../MotionUI'
import { useIsAdmin } from '../../hooks/useIsAdmin'
import { USER_FILTERS, personName, userFilterLabel } from '../../lib/admin'
import { imageUrl } from '../../lib/data'
import { errorMessage } from '../../lib/errors'
import { useTabletLayout } from '../../lib/tabletLayout'
import { supabase } from '../../lib/supabase'

const PAGE_SIZE = 25

function FilterRow({ value, onChange }) {
  const options = ['', ...USER_FILTERS]
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
    {options.map(option => {
      const selected = value === option
      return <TouchableOpacity key={option || 'all'} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => onChange(option)} style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: selected ? C.green : C.line, backgroundColor: selected ? C.green : C.card, justifyContent: 'center' }}><Text style={{ color: selected ? 'white' : C.text, fontWeight: '700', fontSize: 13 }}>{userFilterLabel[option || 'all']}</Text></TouchableOpacity>
    })}
  </ScrollView>
}

export default function UserDirectory() {
  const router = useRouter(); const insets = useSafeAreaInsets(); const L = useTabletLayout({ maxWidth: 868 })
  const { isAdmin, loading: adminLoading, error: adminError, refresh: refreshAdmin } = useIsAdmin()
  const [items, setItems] = useState([]); const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [page, setPage] = useState(0); const [more, setMore] = useState(false)
  const [search, setSearch] = useState(''); const [query, setQuery] = useState(''); const [filter, setFilter] = useState('')
  const revision = useRef(0)

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])

  const load = useCallback(async (next = 0) => {
    if (!isAdmin) return
    const request = ++revision.current
    setLoading(true); setError('')
    try {
      const { data, error: err } = await supabase.rpc('admin_search_users', {
        p_query: query || null, p_filter: filter || null,
        p_offset: next * PAGE_SIZE, p_limit: PAGE_SIZE,
      })
      if (err) throw err
      if (request !== revision.current) return
      const rows = data || []
      let enriched = rows
      if (rows.length > 0) {
        const { data: profileRows } = await supabase.from('profiles').select('id,avatar_path').in('id', rows.map(row => row.id))
        if (request !== revision.current) return
        if (profileRows?.length) {
          const pathById = Object.fromEntries(profileRows.map(row => [row.id, row.avatar_path]))
          enriched = await Promise.all(rows.map(async row => ({
            ...row,
            avatarUrl: pathById[row.id] ? await imageUrl('avatars', pathById[row.id]) : null,
          })))
          if (request !== revision.current) return
        }
      }
      setItems(previous => next ? [...previous, ...enriched] : enriched)
      if (!next) setTotal(rows[0]?.total_count || 0)
      setPage(next); setMore(rows.length === PAGE_SIZE)
    } catch (e) { if (request === revision.current) setError(errorMessage(e, 'Could not load accounts. Please try again.')) }
    finally { if (request === revision.current) setLoading(false) }
  }, [isAdmin, query, filter])

  useFocusEffect(useCallback(() => {
    if (!adminLoading && isAdmin) load(0)
    return () => { revision.current++ }
  }, [adminLoading, isAdmin, load]))

  const goBack = () => router.canGoBack() ? router.back() : router.replace('/(dashboard)/admin')
  const denied = !adminLoading && !isAdmin

  return <View style={ui.page}><FlatList data={denied ? [] : items} keyExtractor={item => item.id} refreshing={loading && page === 0 && items.length > 0} onRefresh={() => load()}
    contentContainerStyle={[ui.content, { paddingBottom: Math.max(insets.bottom, 24), flexGrow: 1 }, L.contentStyle]}
    ListHeaderComponent={<>
      <PageHeader title="Users" onBack={goBack} />
      <Text style={[ui.muted, { lineHeight: 21, marginBottom: 14 }]}>Search every account, open one to review activity and restrictions, or manage administrator access.</Text>
      <View style={[ui.card, { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 4, marginBottom: 10 }]}>
        <Ionicons name="search-outline" size={20} color={C.muted} />
        <TextInput value={search} onChangeText={setSearch} placeholder="Search name or email" placeholderTextColor={C.muted} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search accounts" style={{ flex: 1, minHeight: 44, color: C.text, fontSize: 15 }} />
        {!!search && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10} onPress={() => setSearch('')}><Ionicons name="close-circle" size={20} color={C.muted} /></TouchableOpacity>}
      </View>
      <FilterRow value={filter} onChange={setFilter} />
      <Text style={[ui.muted, { fontSize: 12, marginTop: 10, marginBottom: 4 }]}>{loading && !items.length ? 'Loading accounts...' : `${total} ${total === 1 ? 'account' : 'accounts'}`}</Text>
      {!!adminError && <Text style={ui.error} accessibilityLiveRegion="polite">{adminError}</Text>}
      {denied && <View style={[ui.card, { padding: 18, marginTop: 8 }]}><View style={[ui.row, { gap: 10, alignItems: 'flex-start' }]}><Ionicons name="shield-checkmark-outline" size={24} color={C.green} /><View style={{ flex: 1 }}><Text style={ui.heading}>Administrator access required</Text><Text style={[ui.muted, { lineHeight: 21, marginTop: 6 }]}>This account is not on the administrator list. Ask a project owner to add it with the Supabase SQL editor.</Text></View></View><TouchableOpacity accessibilityRole="button" onPress={refreshAdmin} style={[ui.outline, { marginTop: 14 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Check again</Text></TouchableOpacity></View>}
      {!!error && !denied && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" style={[ui.outline, { marginBottom: 12 }]} onPress={() => load()}><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>}
    </>}
    renderItem={({ item }) => {
      const name = personName(item)
      return <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${name}, ${item.email || 'no email'}`} onPress={() => router.push({ pathname: '/(dashboard)/admin/users/[id]', params: { id: item.id } })} style={[ui.card, { padding: 14 }]}>
        <View style={[ui.row, { gap: 10 }]}>
          <Avatar uri={item.avatarUrl} size={40} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.text, fontWeight: '700', fontSize: 16 }} numberOfLines={1}>{name}</Text>
            <Text style={[ui.muted, { fontSize: 13, marginTop: 2 }]} numberOfLines={1}>{item.email || 'No email on file'}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.muted} />
        </View>
        {(item.is_admin || item.restriction_level !== 'none' || !item.verified) && <View style={[ui.row, { gap: 6, flexWrap: 'wrap', marginTop: 10 }]}>
          <AdminRoleBadge admin={item.is_admin} />
          <RestrictionBadge level={item.restriction_level} />
          <VerificationBadge verified={item.verified} />
        </View>}
        <Text style={[ui.muted, { fontSize: 12, marginTop: 8 }]}>Joined {new Date(item.created_at).toLocaleDateString()}</Text>
      </TouchableOpacity>
    }}
    ListEmptyComponent={denied ? null : loading ? <PostListSkeleton variant="request" count={3} /> : !error ? <View style={{ alignItems: 'center', paddingHorizontal: 20, paddingVertical: 40 }}><View style={{ width: 54, height: 54, borderRadius: 14, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="people-outline" size={27} color={C.green} /></View><Text style={[ui.heading, { fontSize: 18, marginTop: 16, textAlign: 'center' }]}>No accounts in this view</Text><Text style={[ui.muted, { marginTop: 8, lineHeight: 21, textAlign: 'center' }]}>Try another search or filter.</Text></View> : null}
    ListFooterComponent={more && !denied ? <TouchableOpacity accessibilityRole="button" disabled={loading} style={[ui.outline, { marginTop: 4 }]} onPress={() => load(page + 1)}><Text style={{ color: C.green, fontWeight: '700' }}>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : null} />
  </View>
}
