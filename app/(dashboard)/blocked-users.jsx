import { useCallback, useState } from 'react'
import { FlatList, Modal, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { C, ui } from '../../components/AppUI'
import { PostListSkeleton } from '../../components/MotionUI'
import { useToast } from '../../components/Toast'
import { errorMessage } from '../../lib/errors'
import { supabase } from '../../lib/supabase'
import { useUser } from '../../hooks/useUser'

const PAGE_SIZE = 30
export default function BlockedUsers() {
  const router = useRouter(); const { user } = useUser(); const toast = useToast()
  const [blocks, setBlocks] = useState([]); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [selected, setSelected] = useState(null); const [page, setPage] = useState(0); const [more, setMore] = useState(false)
  const load = useCallback(async (next = 0) => {
    if (!user?.id) return
    setLoading(true); setError('')
    try { const { data, error: err } = await supabase.from('user_blocks').select('blocked_id,created_at,profiles!user_blocks_blocked_id_fkey(first_name,last_name)').eq('blocker_id', user.id).order('created_at', { ascending: false }).order('blocked_id').range(next * PAGE_SIZE, (next + 1) * PAGE_SIZE - 1); if (err) throw err; setBlocks(previous => next ? [...previous, ...data] : data); setPage(next); setMore(data.length === PAGE_SIZE) }
    catch (e) { setError(errorMessage(e, 'Could not load blocked users. Please try again.')) } finally { setLoading(false) }
  }, [user?.id])
  useFocusEffect(useCallback(() => { load() }, [load]))
  async function unblock() {
    if (!selected || busy) return
    setBusy(true); setError('')
    try { const { error: err } = await supabase.from('user_blocks').delete().eq('blocker_id', user.id).eq('blocked_id', selected.blocked_id); if (err) throw err; setBlocks(previous => previous.filter(item => item.blocked_id !== selected.blocked_id)); setSelected(null); toast('User unblocked.') }
    catch (e) { const message = errorMessage(e, 'Could not unblock this user. Please try again.'); setError(message); setSelected(null); toast(message, 'error') } finally { setBusy(false) }
  }
  const name = item => `${item?.profiles?.first_name || ''} ${item?.profiles?.last_name || ''}`.trim() || 'CVSU user'
  return <View style={ui.page}><FlatList data={blocks} keyExtractor={item => item.blocked_id} refreshing={loading && page === 0} onRefresh={() => load()} contentContainerStyle={[ui.content, { paddingTop: 14, flexGrow: 1 }]}
    ListHeaderComponent={<><View style={[ui.row, { gap: 14, marginBottom: 18 }]}><TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} onPress={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/settings')}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text style={ui.heading}>Blocked users</Text></View><Text style={[ui.muted, { lineHeight: 20, marginBottom: 16 }]}>Blocked users cannot exchange new messages or requests with you.</Text>{!!error && <Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>}</>}
    renderItem={({ item }) => <View style={[ui.card, ui.row, { padding: 14, gap: 12 }]}><View style={{ flex: 1 }}><Text style={[ui.heading, { fontSize: 16 }]}>{name(item)}</Text></View><TouchableOpacity style={[ui.outline, { minHeight: 42 }]} accessibilityRole="button" accessibilityLabel={`Unblock ${name(item)}`} onPress={() => setSelected(item)}><Text style={{ color: C.green, fontWeight: '700' }}>Unblock</Text></TouchableOpacity></View>}
    ListEmptyComponent={loading && !blocks.length ? <PostListSkeleton variant="blocked" /> : !error ? <Text style={[ui.muted, { textAlign: 'center', marginTop: 24 }]}>You haven’t blocked anyone.</Text> : null}
    ListFooterComponent={more ? <TouchableOpacity style={ui.outline} disabled={loading} onPress={() => load(page + 1)}><Text>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : null} />
    <Modal transparent visible={!!selected} animationType="fade" onRequestClose={() => setSelected(null)}><View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#0008' }}><View style={[ui.card, { padding: 18 }]}><Text style={ui.heading}>Unblock {name(selected)}?</Text><Text style={[ui.muted, { marginVertical: 12, lineHeight: 20 }]}>Messaging and new requests can resume if they have not blocked you.</Text><TouchableOpacity style={ui.button} onPress={unblock} disabled={busy} accessibilityRole="button"><Text style={ui.buttonText}>{busy ? 'Please wait...' : 'Unblock'}</Text></TouchableOpacity><TouchableOpacity style={[ui.outline, { marginTop: 8 }]} onPress={() => setSelected(null)} disabled={busy} accessibilityRole="button"><Text>Cancel</Text></TouchableOpacity></View></View></Modal>
  </View>
}
