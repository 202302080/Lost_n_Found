import { errorMessage } from '../../lib/errors'
import { useCallback, useState } from 'react'
import { ActivityIndicator, FlatList, Modal, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { PostListSkeleton } from '../../components/MotionUI'
import { C, ui } from '../../components/AppUI'
import { useUser } from '../../hooks/useUser'
import { supabase } from '../../lib/supabase'
import { useToast } from '../../components/Toast'

const PAGE_SIZE = 30
const nameOf = p => `${p?.first_name || ''} ${p?.last_name || ''}`.trim() || 'CVSU user'

export default function Claims({ onBack }) {
  const router = useRouter(); const insets = useSafeAreaInsets(); const { user, notifyPostsChanged } = useUser(); const toast = useToast()
  const [claims, setClaims] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [confirmation, setConfirmation] = useState(null); const [page, setPage] = useState(0); const [more, setMore] = useState(false)
  const load = useCallback(async (next = 0) => {
    setLoading(true); setError('')
    try {
      const { data, error: err } = await supabase.from('post_claims').select('*,posts(id,item,type,status),poster:profiles!post_claims_poster_id_fkey(first_name,last_name),requester:profiles!post_claims_requester_id_fkey(first_name,last_name)').order('created_at', { ascending: false }).order('id', { ascending: false }).range(next * PAGE_SIZE, (next + 1) * PAGE_SIZE - 1)
      if (err) throw err
      setClaims(prev => next ? [...prev, ...data] : data); setPage(next); setMore(data.length === PAGE_SIZE)
    } catch (e) { setError(errorMessage(e, 'Could not load requests. Please try again.')) } finally { setLoading(false) }
  }, [])
  useFocusEffect(useCallback(() => { load() }, [load]))
  async function act(id, action) {
    setBusy(true); setError('')
    try { const { error: err } = await supabase.rpc('transition_post_claim', { p_claim_id: id, p_action: action }); if (err) throw err; setConfirmation(null); notifyPostsChanged(); toast('Request updated.'); await load() }
    catch (e) { const message = errorMessage(e, 'Could not update the request. Refresh and try again.'); setError(message); setConfirmation(null); toast(message, 'error') } finally { setBusy(false) }
  }
  const ask = (claim, action) => setConfirmation({ id: claim.id, action })
  const descriptions = { accept: 'Accept this request and arrange a handover with the other person?', reject: 'Decline this request?', cancel: 'Cancel this request or handover?', confirm: 'Confirm that the item has been handed over? The post is marked returned after both people confirm.' }
  const labels = { accept: 'Accept request', reject: 'Decline', cancel: 'Cancel request', confirm: 'Confirm handover' }
  const actionButton = (claim, action, primary = false) => <TouchableOpacity key={action} disabled={busy} onPress={() => ask(claim, action)} style={[primary ? ui.button : ui.outline, { flexGrow: 1, minWidth: 110, minHeight: 42 }]}><Text style={{ fontWeight: '700', color: primary ? 'white' : C.text }}>{labels[action]}</Text></TouchableOpacity>
  return <View style={ui.page}><FlatList data={claims} keyExtractor={item => item.id} contentContainerStyle={[ui.content, { paddingTop: insets.top + 14, flexGrow: 1 }]} refreshing={loading && page === 0} onRefresh={() => load()}
    ListHeaderComponent={<><View style={[ui.row, { justifyContent: 'space-between', marginBottom: 18 }]}><TouchableOpacity onPress={onBack || (() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/profile'))} accessibilityLabel="Back"><Ionicons name="arrow-back" size={23} color={C.text} /></TouchableOpacity><Text style={[ui.heading, { fontSize: 19 }]}>Requests & handovers</Text><View style={{ width: 23 }} /></View><Text style={[ui.muted, { lineHeight: 20, marginBottom: 16 }]}>Review requests and confirm after the item has been handed over.</Text>{!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" onPress={() => load()} style={[ui.outline, { marginBottom: 12 }]}><Text style={{ color: C.green, fontWeight: "700" }}>Try again</Text></TouchableOpacity></View>}</>}
    renderItem={({ item }) => { const own = item.poster_id === user.id; const post = item.posts; const other = own ? item.requester : item.poster; const myConfirmed = own ? item.poster_confirmed_at : item.requester_confirmed_at; const otherConfirmed = own ? item.requester_confirmed_at : item.poster_confirmed_at; const counterpartRole = post?.type === 'found' ? (own ? 'Possible owner' : 'Finder') : (own ? 'Finder' : 'Person who lost it'); return <View style={[ui.card, { padding: 14 }]}><TouchableOpacity onPress={() => router.push({ pathname: '/(dashboard)/post/[id]', params: { id: item.post_id } })}><Text style={[ui.heading, { fontSize: 17 }]}>{post?.item || 'Post'}</Text><Text style={[ui.muted, { marginTop: 4 }]}>{post?.type === 'lost' ? 'Lost post' : 'Found post'}  |  {counterpartRole}: {nameOf(other)}</Text></TouchableOpacity><Text style={{ color: C.green, fontWeight: '700', marginTop: 12, textTransform: 'capitalize' }}>{item.status === 'completed' ? 'Returned - both confirmed' : item.status}</Text><Text style={{ color: C.text, marginTop: 8, lineHeight: 20 }}>{item.details}</Text><Text style={[ui.muted, { fontSize: 12, marginTop: 8 }]}>{new Date(item.created_at).toLocaleString()}</Text>{item.status === 'accepted' && <Text style={[ui.muted, { marginTop: 10, lineHeight: 20 }]}>{myConfirmed ? 'You confirmed the handover.' : 'You have not confirmed the handover.'}{'\n'}{otherConfirmed ? 'The other person confirmed.' : 'Waiting for the other person to confirm.'}{'\n'}{own ? 'The requester can use your post contact details to reach you.' : 'Use the contact details on the post to reach the poster.'}</Text>}<View style={[ui.row, { flexWrap: 'wrap', gap: 8, marginTop: 12 }]}>{item.status === 'pending' && own && actionButton(item, 'accept', true)}{item.status === 'pending' && own && actionButton(item, 'reject')}{item.status === 'pending' && !own && actionButton(item, 'cancel')}{item.status === 'accepted' && !myConfirmed && actionButton(item, 'confirm', true)}{item.status === 'accepted' && actionButton(item, 'cancel')}</View></View> }}
    ListEmptyComponent={!loading && !error ? <Text style={[ui.muted, { textAlign: 'center', marginTop: 24 }]}>No requests yet. Responses to your posts and requests you send will appear here.</Text> : null}
    ListFooterComponent={more ? <TouchableOpacity disabled={loading} style={[ui.outline, { marginTop: 8 }]} onPress={() => load(page + 1)}><Text>{loading ? 'Loading...' : 'Load more'}</Text></TouchableOpacity> : loading && !claims.length ? <PostListSkeleton claims /> : null} />
    <Modal visible={!!confirmation} transparent animationType="fade" onRequestClose={() => setConfirmation(null)}><View style={{ flex: 1, justifyContent: 'center', backgroundColor: '#0008', padding: 24 }}><View style={[ui.card, { padding: 20 }]}><Text style={ui.heading}>{confirmation ? labels[confirmation.action] : ''}</Text><Text style={[ui.muted, { marginVertical: 14, lineHeight: 21 }]}>{confirmation ? descriptions[confirmation.action] : ''}</Text><TouchableOpacity disabled={busy} style={ui.button} onPress={() => act(confirmation.id, confirmation.action)}><Text style={ui.buttonText}>{busy ? 'Saving...' : 'Yes, continue'}</Text></TouchableOpacity><TouchableOpacity disabled={busy} style={[ui.outline, { marginTop: 10 }]} onPress={() => setConfirmation(null)}><Text>Go back</Text></TouchableOpacity></View></View></Modal>
  </View>
}
