import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FlatList, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { PageHeader } from '../AccountUI'
import { C, ui } from '../AppUI'
import { PostListSkeleton } from '../MotionUI'
import { useIsAdmin } from '../../hooks/useIsAdmin'
import { useUser } from '../../hooks/useUser'
import {
  AUDIT_ENTITY_TYPES, auditActionLabel, auditEntityKey, auditEntityLabel,
  auditTargetRoute, personName,
} from '../../lib/admin'
import { errorMessage } from '../../lib/errors'
import { useTabletLayout } from '../../lib/tabletLayout'
import { supabase } from '../../lib/supabase'

const PAGE_SIZE = 25
const DAY_OPTIONS = [
  { value: null, label: 'All time' },
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
]
const DETAIL_ORDER = [
  'reason', 'kind', 'status', 'outcome',
  'from_status', 'to_status', 'from_priority', 'to_priority',
  'from_outcome', 'to_outcome', 'email', 'ends_at',
  'evidence_id', 'restriction_id', 'comment_id',
]
const DETAIL_LABELS = {
  reason: 'Reason',
  kind: 'Restriction',
  status: 'Status',
  outcome: 'Outcome',
  from_status: 'Previous status',
  to_status: 'New status',
  from_priority: 'Previous priority',
  to_priority: 'New priority',
  from_outcome: 'Previous outcome',
  to_outcome: 'New outcome',
  email: 'Account email',
  ends_at: 'Ends',
  evidence_id: 'Evidence ID',
  restriction_id: 'Restriction ID',
  comment_id: 'Comment ID',
}
const TECHNICAL_KEYS = new Set(['evidence_id', 'restriction_id', 'comment_id'])

function paramValue(value) {
  if (Array.isArray(value)) return typeof value[0] === 'string' ? value[0] : ''
  return typeof value === 'string' ? value : ''
}

function FilterRow({ label, value, onChange, options, allLabel, allValue = '' }) {
  const items = allLabel !== undefined ? [{ value: allValue, label: allLabel }, ...options] : options
  return <View style={{ marginBottom: 10 }}>
    <Text style={[ui.muted, { fontSize: 12, fontWeight: '700', marginBottom: 6 }]}>{label}</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {items.map(option => {
        const selected = value === option.value
        return <TouchableOpacity key={`${String(option.value)}`} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => onChange(option.value)} style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: selected ? C.green : C.line, backgroundColor: selected ? C.green : C.card, justifyContent: 'center' }}>
          <Text style={{ color: selected ? 'white' : C.text, fontWeight: '700', fontSize: 13 }}>{option.label}</Text>
        </TouchableOpacity>
      })}
    </ScrollView>
  </View>
}

function EntityBadge({ entityType }) {
  const key = auditEntityKey(entityType)
  const tones = {
    moderation_case: { backgroundColor: '#fdf3f1', color: '#a63429' },
    post: { backgroundColor: C.sage, color: C.green },
    claim: { backgroundColor: C.orange, color: '#8b390d' },
    profile: { backgroundColor: C.group, color: C.muted },
  }
  const tone = tones[key] || tones.profile
  return <View style={{ backgroundColor: tone.backgroundColor, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}><Text style={{ color: tone.color, fontSize: 11, fontWeight: '700' }}>{auditEntityLabel(entityType).toUpperCase()}</Text></View>
}

function displayValue(value) {
  if (value == null || value === '') return 'Not recorded'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'object') return JSON.stringify(value)
  const text = String(value)
  return text.length > 180 ? `${text.slice(0, 177)}...` : text
}

function detailLines(detail) {
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return []
  const keys = Object.keys(detail)
  const ordered = [
    ...DETAIL_ORDER.filter(key => keys.includes(key)),
    ...keys.filter(key => !DETAIL_ORDER.includes(key)),
  ]
  return ordered.map(key => ({
    key,
    label: DETAIL_LABELS[key] || key.replace(/_/g, ' '),
    value: displayValue(detail[key]),
    technical: TECHNICAL_KEYS.has(key),
  }))
}

function timestamp(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export default function AuditLogDirectory() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const params = useLocalSearchParams()
  const { isAdmin, loading: adminLoading, error: adminError, refresh: refreshAdmin } = useIsAdmin()
  const { user } = useUser()
  const L = useTabletLayout({ maxWidth: 868 })

  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [action, setAction] = useState('')
  const [entityType, setEntityType] = useState(() => auditEntityKey(paramValue(params.entity_type)))
  const [days, setDays] = useState(null)
  const [actorOnly, setActorOnly] = useState(false)
  const [caseId, setCaseId] = useState(() => paramValue(params.case))
  const [recordId, setRecordId] = useState(() => paramValue(params.entity_id))
  const [options, setOptions] = useState(null)
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState({})
  const revision = useRef(0)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250)
    return () => clearTimeout(timer)
  }, [search])

  // Deep links can change while this screen is mounted.
  useEffect(() => {
    setCaseId(paramValue(params.case))
    setRecordId(paramValue(params.entity_id))
    const type = paramValue(params.entity_type)
    if (type) setEntityType(auditEntityKey(type))
  }, [params.case, params.entity_id, params.entity_type])

  const loadOptions = useCallback(async () => {
    if (!isAdmin) return
    try {
      const { data, error: err } = await supabase.rpc('admin_get_audit_filter_options')
      if (err) throw err
      setOptions(data && typeof data === 'object' ? data : null)
    } catch {
      // The static action and entity lists below still keep the browser usable.
    }
  }, [isAdmin])

  const load = useCallback(async (offset = 0, append = false) => {
    if (!isAdmin) return
    const request = ++revision.current
    if (append) setLoadingMore(true)
    else setLoading(true)
    setError('')
    try {
      const { data, error: err } = await supabase.rpc('admin_list_audit_log', {
        p_search: debouncedSearch || null,
        p_action: action || null,
        p_entity_type: entityType || null,
        p_actor_id: actorOnly && user?.id ? user.id : null,
        p_case_id: caseId || null,
        p_entity_id: recordId || null,
        p_days: days,
        p_limit: PAGE_SIZE,
        p_offset: offset,
      })
      if (err) throw err
      if (request !== revision.current) return
      const list = Array.isArray(data) ? data : []
      setRows(previous => append ? [...previous, ...list] : list)
      if (list.length) setTotal(Number(list[0].total_count || 0))
      else if (!append) setTotal(0)
    } catch (e) {
      if (request === revision.current) setError(errorMessage(e, 'Could not load the audit log. Please try again.'))
    } finally {
      if (request === revision.current) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }, [isAdmin, debouncedSearch, action, entityType, actorOnly, user?.id, caseId, recordId, days])

  useFocusEffect(useCallback(() => {
    if (!adminLoading && isAdmin) loadOptions()
  }, [adminLoading, isAdmin, loadOptions]))

  useFocusEffect(useCallback(() => {
    if (!adminLoading && isAdmin) load(0, false)
    return () => { revision.current++ }
  }, [adminLoading, isAdmin, load]))

  const actionOptions = useMemo(() => {
    const values = new Set(Object.keys(auditActionLabel))
    for (const item of options?.actions || []) if (item?.value) values.add(item.value)
    return [...values]
      .sort((a, b) => (auditActionLabel[a] || a).localeCompare(auditActionLabel[b] || b))
      .map(value => ({ value, label: auditActionLabel[value] || value }))
  }, [options])

  const entityOptions = useMemo(() => {
    const values = new Set(AUDIT_ENTITY_TYPES)
    for (const item of options?.entity_types || []) {
      const key = auditEntityKey(item?.value)
      if (key) values.add(key)
    }
    return [...values]
      .sort((a, b) => auditEntityLabel(a).localeCompare(auditEntityLabel(b)))
      .map(value => ({ value, label: auditEntityLabel(value) }))
  }, [options])

  const goBack = () => router.canGoBack() ? router.back() : router.replace('/(dashboard)/admin')
  const denied = !adminLoading && !isAdmin
  const filteredRecord = recordId ? auditEntityLabel(entityType || 'record') : ''
  const hasRecordFilter = !!(caseId || recordId)

  function clearRecordFilter() {
    setCaseId('')
    setRecordId('')
  }

  function changeEntityType(value) {
    // A single-record filter only makes sense for its own target type.
    if (recordId && value !== entityType) setRecordId('')
    setEntityType(value)
  }

  function renderRow(item) {
    const rowKey = String(item.id)
    const actor = personName({ first_name: item.actor_first_name, last_name: item.actor_last_name }, item.actor_email || 'System')
    const route = auditTargetRoute(item)
    const lines = detailLines(item.detail)
    const summary = lines.filter(line => !line.technical).slice(0, 2)
    const isOpen = !!expanded[rowKey]
    return <View style={[ui.card, { padding: 14 }]}>
      <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }]}>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '700', flex: 1 }}>{auditActionLabel[item.action] || item.action}</Text>
        <EntityBadge entityType={item.entity_type} />
      </View>
      <Text style={[ui.muted, { fontSize: 12, marginTop: 4 }]}>By {actor} · {timestamp(item.created_at)}</Text>
      {summary.map(line => <Text key={line.key} style={{ color: C.text, fontSize: 13, lineHeight: 19, marginTop: 6 }}><Text style={{ fontWeight: '700' }}>{line.label}: </Text>{line.value}</Text>)}
      <View style={[ui.row, { gap: 16, flexWrap: 'wrap', marginTop: 8 }]}>
        <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: isOpen }} accessibilityLabel={isOpen ? 'Hide audit entry details' : 'Show audit entry details'} onPress={() => setExpanded(previous => ({ ...previous, [rowKey]: !previous[rowKey] }))} style={{ minHeight: 36, justifyContent: 'center' }}>
          <Text style={{ color: C.green, fontWeight: '700', fontSize: 13 }}>{isOpen ? 'Hide details' : 'Details'}</Text>
        </TouchableOpacity>
        {route ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Open the related record" onPress={() => router.push(route)} style={{ minHeight: 36, justifyContent: 'center', flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <Text style={{ color: C.green, fontWeight: '700', fontSize: 13 }}>Open record</Text>
          <Ionicons name="chevron-forward" size={14} color={C.green} />
        </TouchableOpacity> : null}
      </View>
      {isOpen ? <View style={{ marginTop: 8, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8 }}>
        {lines.length === 0 ? <Text style={[ui.muted, { fontSize: 12 }]}>No extra details were recorded.</Text> : lines.map(line => <Text key={line.key} selectable style={{ color: C.text, fontSize: 12, lineHeight: 18, marginTop: 3 }}><Text style={{ color: C.muted, fontWeight: '700' }}>{line.label}: </Text>{line.value}</Text>)}
      </View> : null}
    </View>
  }

  return <View style={ui.page}>
    <FlatList
      data={denied ? [] : rows}
      keyExtractor={item => String(item.id)}
      refreshing={loading && rows.length > 0}
      onRefresh={() => load(0, false)}
      contentContainerStyle={[ui.content, { paddingTop: 0, paddingBottom: Math.max(insets.bottom, 24), flexGrow: 1 }, L.contentStyle]}
      ListHeaderComponent={<>
        <PageHeader title="Audit log" onBack={goBack} />
        <Text style={[ui.muted, { lineHeight: 21, marginBottom: 14 }]}>Every recorded administrator action, newest first. Entries are read-only and keep their original actor, target and reason.</Text>
        {!!adminError && <Text style={ui.error} accessibilityLiveRegion="polite">{adminError}</Text>}
        {denied ? <View style={[ui.card, { padding: 18, marginTop: 8 }]}>
          <View style={[ui.row, { gap: 10, alignItems: 'flex-start' }]}>
            <Ionicons name="shield-checkmark-outline" size={24} color={C.green} />
            <View style={{ flex: 1 }}><Text style={ui.heading}>Administrator access required</Text><Text style={[ui.muted, { lineHeight: 21, marginTop: 6 }]}>This account is not on the administrator list. Ask a project owner to add it with the Supabase SQL editor.</Text></View>
          </View>
          <TouchableOpacity accessibilityRole="button" onPress={refreshAdmin} style={[ui.outline, { marginTop: 14 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Check again</Text></TouchableOpacity>
        </View> : <>
          <View style={[ui.card, { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 4, marginBottom: 10 }]}>
            <Ionicons name="search-outline" size={20} color={C.muted} />
            <TextInput value={search} onChangeText={setSearch} placeholder="Search actor, email, action, ID or reason" placeholderTextColor={C.muted} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search audit log" style={{ flex: 1, minHeight: 44, color: C.text, fontSize: 15 }} />
            {!!search && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10} onPress={() => setSearch('')}><Ionicons name="close-circle" size={20} color={C.muted} /></TouchableOpacity>}
          </View>
          <FilterRow label="ACTION" value={action} onChange={setAction} allLabel="All actions" options={actionOptions} />
          <FilterRow label="TARGET TYPE" value={entityType} onChange={changeEntityType} allLabel="All targets" options={entityOptions} />
          <FilterRow label="WHEN" value={days} onChange={setDays} allLabel="All time" allValue={null} options={DAY_OPTIONS.filter(option => option.value !== null)} />
          {!!user?.id && <FilterRow label="ACTOR" value={actorOnly ? 'me' : ''} onChange={value => setActorOnly(value === 'me')} allLabel="Anyone" options={[{ value: 'me', label: 'Only my actions' }]} />}
          {hasRecordFilter && <View style={[ui.card, { padding: 12, marginBottom: 10, backgroundColor: C.sage, borderColor: C.line }]}>
            <View style={[ui.row, { justifyContent: 'space-between', gap: 10 }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontWeight: '700' }}>{caseId ? 'Filtered to one case' : `Filtered to one ${filteredRecord.toLowerCase()}`}</Text>
                <Text style={[ui.muted, { fontSize: 12, marginTop: 2 }]} numberOfLines={1}>{caseId || recordId}</Text>
              </View>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear record filter" onPress={clearRecordFilter} style={{ minHeight: 36, justifyContent: 'center' }}><Text style={{ color: C.green, fontWeight: '700' }}>Clear</Text></TouchableOpacity>
            </View>
          </View>}
          <Text style={[ui.muted, { fontSize: 12, marginTop: 2, marginBottom: 4 }]}>{loading && !rows.length ? 'Loading audit entries...' : `${total} ${total === 1 ? 'entry' : 'entries'}`}</Text>
          {!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" style={[ui.outline, { marginBottom: 12 }]} onPress={() => load(0, false)}><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>}
        </>}
      </>}
      renderItem={({ item }) => renderRow(item)}
      ListEmptyComponent={denied ? null : loading ? <PostListSkeleton count={5} /> : !error ? <View style={{ alignItems: 'center', paddingHorizontal: 20, paddingVertical: 40 }}>
        <View style={{ width: 54, height: 54, borderRadius: 14, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="list-outline" size={27} color={C.green} /></View>
        <Text style={[ui.heading, { fontSize: 18, marginTop: 16, textAlign: 'center' }]}>No audit entries in this view</Text>
        <Text style={[ui.muted, { marginTop: 8, lineHeight: 21, textAlign: 'center' }]}>Try another search, action or date range.</Text>
      </View> : null}
      ListFooterComponent={!denied && rows.length > 0 && rows.length < total ? <TouchableOpacity accessibilityRole="button" disabled={loadingMore} style={[ui.outline, { marginTop: 4 }]} onPress={() => load(rows.length, true)}><Text style={{ color: C.green, fontWeight: '700' }}>{loadingMore ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : null}
    />
  </View>
}
