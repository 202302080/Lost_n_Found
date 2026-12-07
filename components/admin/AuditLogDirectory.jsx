import { useCallback, useEffect, useRef, useState } from 'react'
import { FlatList, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { PageHeader } from '../AccountUI'
import { C, ui } from '../AppUI'
import { PostListSkeleton } from '../MotionUI'
import { useIsAdmin } from '../../hooks/useIsAdmin'
import {
  AUDIT_ENTITY_TYPES,
  auditActionLabel,
  auditEntityTypeLabel,
  auditTargetRoute,
  personName,
} from '../../lib/admin'
import { errorMessage } from '../../lib/errors'
import { useTabletLayout } from '../../lib/tabletLayout'
import { supabase } from '../../lib/supabase'

const PAGE_SIZE = 25
const DAY_OPTIONS = [
  { label: 'All time', value: null },
  { label: '7d', value: 7 },
  { label: '30d', value: 30 },
  { label: '90d', value: 90 },
]

function ChipRow({ options, value, onChange }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {options.map((opt) => {
        const active = value === opt.value
        return (
          <TouchableOpacity
            key={String(opt.value)}
            onPress={() => onChange(opt.value)}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: active ? C.accent : C.border,
              backgroundColor: active ? C.accent : C.surface,
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '600', color: active ? '#fff' : C.text }}>
              {opt.label}
            </Text>
          </TouchableOpacity>
        )
      })}
    </ScrollView>
  )
}

function formatDetail(detail) {
  if (!detail || typeof detail !== 'object') return null
  const parts = []
  if (detail.reason) parts.push(`Reason: ${detail.reason}`)
  if (detail.status) parts.push(`Status: ${detail.status}`)
  if (detail.outcome) parts.push(`Outcome: ${detail.outcome}`)
  if (detail.kind) parts.push(`Kind: ${detail.kind}`)
  if (parts.length > 0) return parts.join(' · ')
  const keys = Object.keys(detail)
  if (keys.length === 0) return null
  return keys.map((k) => `${k}: ${String(detail[k])}`).join(' · ')
}

function formatTimestamp(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export default function AuditLogDirectory() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { isAdmin, loading: adminLoading } = useIsAdmin()
  const { contentMaxWidth } = useTabletLayout()

  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [entityType, setEntityType] = useState('')
  const [days, setDays] = useState(null)
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(null)
  const requestId = useRef(0)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 250)
    return () => clearTimeout(t)
  }, [search])

  const load = useCallback(
    async (offset = 0, append = false) => {
      if (!isAdmin) return
      const id = ++requestId.current
      if (append) setLoadingMore(true)
      else setLoading(true)
      setError(null)
      try {
        const { data, error: rpcError } = await supabase.rpc('admin_list_audit_log', {
          p_search: debouncedSearch || null,
          p_action: null,
          p_entity_type: entityType || null,
          p_days: days,
          p_limit: PAGE_SIZE,
          p_offset: offset,
        })
        if (rpcError) throw rpcError
        if (id !== requestId.current) return
        const list = Array.isArray(data) ? data : []
        setRows((prev) => (append ? [...prev, ...list] : list))
        setTotal(list.length > 0 ? Number(list[0].total_count || 0) : append ? total : 0)
      } catch (err) {
        if (id !== requestId.current) return
        setError(errorMessage(err, 'Could not load audit log.'))
      } finally {
        if (id === requestId.current) {
          setLoading(false)
          setLoadingMore(false)
        }
      }
    },
    [isAdmin, debouncedSearch, entityType, days, total]
  )

  useFocusEffect(
    useCallback(() => {
      if (isAdmin) load(0, false)
    }, [isAdmin, load])
  )

  if (adminLoading) {
    return (
      <View style={[ui.screen, { paddingTop: insets.top }]}>
        <PageHeader title="Audit log" onBack={() => router.back()} />
        <View style={{ padding: 16 }}>
          <PostListSkeleton count={5} />
        </View>
      </View>
    )
  }

  if (!isAdmin) {
    return (
      <View style={[ui.screen, { paddingTop: insets.top, justifyContent: 'center', alignItems: 'center', padding: 24 }]}>
        <Text style={{ fontSize: 16, fontWeight: '600', color: C.text }}>Admin access required.</Text>
      </View>
    )
  }

  const entityOptions = [
    { label: 'All types', value: '' },
    ...AUDIT_ENTITY_TYPES.map((t) => ({ label: auditEntityTypeLabel[t] || t, value: t })),
  ]

  return (
    <View style={[ui.screen, { paddingTop: insets.top }]}>
      <PageHeader title="Audit log" onBack={() => router.back()} />
      <View style={{ flex: 1, alignItems: 'center' }}>
        <View style={{ flex: 1, width: '100%', maxWidth: contentMaxWidth }}>
          <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, gap: 10 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: C.surface,
                borderWidth: 1,
                borderColor: C.border,
                borderRadius: 12,
                paddingHorizontal: 12,
                height: 42,
                gap: 8,
              }}
            >
              <Ionicons name="search-outline" size={18} color={C.muted} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search actor, action, ID, or reason..."
                placeholderTextColor={C.muted}
                style={{ flex: 1, color: C.text, fontSize: 14 }}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {search.length > 0 ? (
                <TouchableOpacity onPress={() => setSearch('')} accessibilityLabel="Clear search">
                  <Ionicons name="close-circle" size={18} color={C.muted} />
                </TouchableOpacity>
              ) : null}
            </View>

            <ChipRow options={DAY_OPTIONS} value={days} onChange={setDays} />
            <ChipRow options={entityOptions} value={entityType} onChange={setEntityType} />

            <Text style={{ fontSize: 12, color: C.muted }}>
              {loading ? 'Loading...' : `${total} ${total === 1 ? 'entry' : 'entries'}`}
            </Text>
          </View>

          {error ? (
            <View style={{ padding: 16, gap: 10 }}>
              <Text style={{ color: C.danger || '#dc2626', fontSize: 14 }}>{error}</Text>
              <TouchableOpacity
                onPress={() => load(0, false)}
                style={{
                  alignSelf: 'flex-start',
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 10,
                  backgroundColor: C.accent,
                }}
              >
                <Text style={{ color: '#fff', fontWeight: '600', fontSize: 13 }}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : loading && rows.length === 0 ? (
            <View style={{ padding: 16 }}>
              <PostListSkeleton count={5} />
            </View>
          ) : (
            <FlatList
              data={rows}
              keyExtractor={(item) => String(item.id)}
              contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 24, gap: 10 }}
              ListEmptyComponent={
                <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                  <Text style={{ color: C.muted, fontSize: 14 }}>No audit entries match your filters.</Text>
                </View>
              }
              renderItem={({ item }) => {
                const actor = personName(
                  { first_name: item.actor_first_name, last_name: item.actor_last_name },
                  item.actor_email || 'System'
                )
                const route = auditTargetRoute(item)
                const detailText = formatDetail(item.detail)
                const entityLabel = auditEntityTypeLabel[item.entity_type] || item.entity_type
                const actionLabel = auditActionLabel[item.action] || item.action

                return (
                  <TouchableOpacity
                    disabled={!route}
                    onPress={() => route && router.push(route)}
                    activeOpacity={route ? 0.7 : 1}
                    style={{
                      backgroundColor: C.surface,
                      borderWidth: 1,
                      borderColor: C.border,
                      borderRadius: 14,
                      padding: 14,
                      gap: 6,
                    }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <Text style={{ fontSize: 14, fontWeight: '700', color: C.text, flex: 1 }}>
                        {actionLabel}
                      </Text>
                      <View
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 999,
                          backgroundColor: C.bg,
                          borderWidth: 1,
                          borderColor: C.border,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '600', color: C.muted }}>{entityLabel}</Text>
                      </View>
                    </View>

                    <Text style={{ fontSize: 12, color: C.muted }}>
                      By {actor} · {formatTimestamp(item.created_at)}
                    </Text>

                    {detailText ? (
                      <Text style={{ fontSize: 13, color: C.text }} numberOfLines={2}>
                        {detailText}
                      </Text>
                    ) : null}

                    {route ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: C.accent }}>Open record</Text>
                        <Ionicons name="chevron-forward" size={14} color={C.accent} />
                      </View>
                    ) : null}
                  </TouchableOpacity>
                )
              }}
              ListFooterComponent={
                rows.length < total ? (
                  <TouchableOpacity
                    disabled={loadingMore}
                    onPress={() => load(rows.length, true)}
                    style={{
                      marginTop: 8,
                      paddingVertical: 12,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: C.border,
                      backgroundColor: C.surface,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '600', color: C.text }}>
                      {loadingMore ? 'Loading...' : 'Load more'}
                    </Text>
                  </TouchableOpacity>
                ) : null
              }
            />
          )}
        </View>
      </View>
    </View>
  )
}
