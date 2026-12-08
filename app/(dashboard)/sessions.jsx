import { useCallback, useState } from 'react'
import { Modal, Platform, ScrollView, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { PageHeader } from '../../components/AccountUI'
import { C, ui } from '../../components/AppUI'
import { PostListSkeleton } from '../../components/MotionUI'
import { useToast } from '../../components/Toast'
import { errorMessage } from '../../lib/errors'
import { footerBottomPadding } from '../../lib/safeArea'
import { supabase } from '../../lib/supabase'

function sessionName(session) {
  if (session.is_current) return 'This device'
  const agent = (session.user_agent || '').toLowerCase()
  if (agent.includes('android')) return 'Android device'
  if (/iphone|ipad|ios/.test(agent)) return 'iPhone or iPad'
  if (agent.includes('windows')) return 'Windows device'
  if (agent.includes('macintosh') || agent.includes('mac os')) return 'Mac'
  return 'Other session'
}

export default function Sessions() {
  const router = useRouter(); const toast = useToast(); const insets = useSafeAreaInsets()
  const [sessions, setSessions] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [revoking, setRevoking] = useState(false); const [confirmOpen, setConfirmOpen] = useState(false); const [target, setTarget] = useState(null)
  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { const { data, error: err } = await supabase.rpc('get_my_sessions'); if (err) throw err; setSessions(data || []) }
    catch { setError('Could not load sessions. Please try again.') }
    finally { setLoading(false) }
  }, [])
  useFocusEffect(useCallback(() => { load() }, [load]))
  async function signOutOthers() {
    setRevoking(true)
    try { const { error: err } = await supabase.auth.signOut({ scope: 'others' }); if (err) throw err; setConfirmOpen(false); toast('Other sessions signed out.'); await load() }
    catch (err) { setConfirmOpen(false); toast(errorMessage(err, 'Could not sign out other sessions.'), 'error') }
    finally { setRevoking(false) }
  }
  async function signOutSession() {
    setRevoking(true)
    try { const { error: err } = await supabase.rpc('revoke_my_session', { p_session_id: target.id }); if (err) throw err; setTarget(null); toast('Session signed out.'); await load() }
    catch (err) { toast(errorMessage(err, 'Could not sign out this session.'), 'error') }
    finally { setRevoking(false) }
  }
  return <View style={ui.page}><ScrollView contentContainerStyle={[ui.content, { paddingTop: 0 }]}>
    <PageHeader title="Active sessions" onBack={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/profile')} />
    <Text style={[ui.muted, { lineHeight: 20, marginBottom: 16 }]}>Sessions signed in to your account. Device details may be limited.</Text>
    {loading ? <PostListSkeleton variant="request" count={1} /> : error ? <View style={[ui.card, { padding: 14 }]}><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity onPress={load} accessibilityRole="button" style={[ui.outline, { marginTop: 8 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View> : sessions.length === 0 ? <Text style={ui.muted}>No sessions available.</Text> : sessions.map(session => <View key={session.id} style={[ui.card, ui.row, { padding: 14, gap: 12 }]}><Ionicons name={session.is_current && Platform.OS === 'web' ? 'desktop-outline' : 'phone-portrait-outline'} size={22} color={C.green} /><View style={{ flex: 1 }}><Text style={{ color: C.text, fontWeight: '700' }}>{sessionName(session)}</Text><Text style={[ui.muted, { marginTop: 4 }]}>{session.is_current ? 'Current session' : 'Signed in'}{session.updated_at ? ` · Updated ${new Date(session.updated_at).toLocaleDateString()}` : ''}</Text></View>{!session.is_current && <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Sign out ${sessionName(session)}`} onPress={() => setTarget(session)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}><Text style={{ color: C.green, fontWeight: '700' }}>Sign out</Text></TouchableOpacity>}</View>)}
  </ScrollView>
  {!loading && !error && sessions.some(session => !session.is_current) && <View style={{ backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.line, paddingHorizontal: 16, paddingTop: 10, paddingBottom: footerBottomPadding(insets.bottom) }}><View style={{ width: '100%', maxWidth: 588, alignSelf: 'center' }}><TouchableOpacity accessibilityRole="button" onPress={() => setConfirmOpen(true)} disabled={revoking} style={ui.outline}><Text style={{ color: C.green, fontWeight: '700' }}>Sign out other sessions</Text></TouchableOpacity></View></View>}
  <Modal transparent visible={confirmOpen} animationType="fade" onRequestClose={() => !revoking && setConfirmOpen(false)}><View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#0008' }}><View style={[ui.card, { padding: 20 }]}><Text style={ui.heading}>Sign out other sessions?</Text><Text style={[ui.muted, { marginVertical: 14, lineHeight: 21 }]}>Your current session will stay signed in. Other devices may remain active until their access tokens expire.</Text><TouchableOpacity style={ui.button} disabled={revoking} onPress={signOutOthers} accessibilityRole="button"><Text style={ui.buttonText}>{revoking ? 'Signing out...' : 'Sign out others'}</Text></TouchableOpacity><TouchableOpacity style={[ui.outline, { marginTop: 10 }]} onPress={() => setConfirmOpen(false)} disabled={revoking} accessibilityRole="button"><Text>Cancel</Text></TouchableOpacity></View></View></Modal>
  <Modal transparent visible={!!target} animationType="fade" onRequestClose={() => !revoking && setTarget(null)}><View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#0008' }}><View style={[ui.card, { padding: 20 }]}><Text style={ui.heading}>Sign out this session?</Text><Text style={[ui.muted, { marginVertical: 14, lineHeight: 21 }]}>This session cannot refresh its access. It may remain active until its access token expires. If you do not recognize it, change your password.</Text><TouchableOpacity style={ui.button} disabled={revoking} onPress={signOutSession} accessibilityRole="button"><Text style={ui.buttonText}>{revoking ? 'Signing out...' : 'Sign out session'}</Text></TouchableOpacity><TouchableOpacity style={[ui.outline, { marginTop: 10 }]} onPress={() => setTarget(null)} disabled={revoking} accessibilityRole="button"><Text>Cancel</Text></TouchableOpacity></View></View></Modal>
  </View>
}
