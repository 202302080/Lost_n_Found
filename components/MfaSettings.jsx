import { useEffect, useMemo, useState } from 'react'
import { Text, TextInput, TouchableOpacity, View } from 'react-native'
import { KeyboardAwareScrollView, KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { usePreventRemove, useRouter } from 'expo-router'
import Svg, { Path, Rect } from 'react-native-svg'
import qrcode from 'qrcode-generator'
import { C, ui } from './AppUI'
import { PageHeader } from './AccountUI'
import { useKeyboardOcclusion } from '../hooks/useKeyboardOcclusion'
import { footerBottomPadding } from '../lib/safeArea'
import { supabase } from '../lib/supabase'

function SetupQr({ value }) {
  const qr = useMemo(() => { const item = qrcode(0, 'M'); item.addData(value); item.make(); return item }, [value])
  const count = qr.getModuleCount(); let path = ''
  for (let row = 0; row < count; row++) for (let column = 0; column < count; column++) if (qr.isDark(row, column)) path += `M${column + 4} ${row + 4}h1v1h-1z`
  return <Svg width={190} height={190} viewBox={`0 0 ${count + 8} ${count + 8}`} accessible accessibilityLabel="Authenticator setup QR code"><Rect width={count + 8} height={count + 8} fill="white" /><Path d={path} fill="black" /></Svg>
}
export default function MfaSettings({ onboarding = false, onContinue, continueBusy = false, continueError = '', embedded = false, disabled = false, onBlockingChange }) {
  const router = useRouter(); const insets = useSafeAreaInsets(); const { keyboardOpen } = useKeyboardOcclusion()
  const [factors, setFactors] = useState([]); const [enrollment, setEnrollment] = useState(null); const [code, setCode] = useState(''); const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [removeId, setRemoveId] = useState(''); const [footerHeight, setFooterHeight] = useState(0)
  usePreventRemove(!!enrollment || busy, () => { if (enrollment && !busy) setError('Verify the code or cancel setup before leaving.') })
  useEffect(() => { onBlockingChange?.(!!enrollment || busy); return () => onBlockingChange?.(false) }, [enrollment, busy, onBlockingChange])
  async function load() {
    setError('')
    try { const { data, error: err } = await supabase.auth.mfa.listFactors(); if (err) throw err; setFactors(data.totp.filter(item => item.status === 'verified')) }
    catch (_) { setError('Could not load two-factor settings. Check your connection and try again.') } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])
  async function start() {
    if (busy || disabled) return
    setBusy(true); setError(''); setNotice('')
    try { const { data, error: err } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `${factors.length ? 'Backup authenticator' : 'Authenticator'} ${Date.now()}` }); if (err) throw err; setEnrollment(data); setCode('') }
    catch (_) { setError('Could not start authenticator setup. Try again or continue without it.') } finally { setBusy(false) }
  }
  async function cancelEnrollment() {
    if (!enrollment || busy) return
    setBusy(true); setError('')
    try { const { error: err } = await supabase.auth.mfa.unenroll({ factorId: enrollment.id }); if (err) throw err; setEnrollment(null); setCode('') }
    catch (_) { setError('Could not cancel setup. Check your connection and try again.') } finally { setBusy(false) }
  }
  async function verify() {
    if (!/^\d{6}$/.test(code)) return setError('Enter the 6-digit code from your authenticator.')
    setBusy(true); setError('')
    try { const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId: enrollment.id, code }); if (err) throw err; setEnrollment(null); setCode(''); setNotice('Authenticator added. Add a backup authenticator to help you recover access.'); await load() }
    catch (_) { setError('Could not verify this code. Check it and try again.') } finally { setBusy(false) }
  }
  async function remove() {
    if (!removeId || busy) return
    setBusy(true); setError('')
    try { const { error: err } = await supabase.auth.mfa.unenroll({ factorId: removeId }); if (err) throw err; setRemoveId(''); setNotice('Authenticator removed.'); await load() }
    catch (_) { setError('Could not remove this authenticator. Verify your current session and try again.') } finally { setBusy(false) }
  }
  const content = <>
    {embedded ? <Text accessibilityRole="header" style={[ui.heading, { fontSize: 20, marginTop: 28, marginBottom: 10 }]}>Two-factor authentication</Text> : <PageHeader title="Two-factor authentication" onBack={onboarding || enrollment ? undefined : () => router.canGoBack() ? router.back() : router.replace('/(dashboard)/profile')} />}
    <Text style={[ui.muted, { lineHeight: 21, marginBottom: 16 }]}>Protect your account with a code from an authenticator app. Add a backup authenticator on a separate device in case you lose your primary device.</Text>
    {enrollment ? <><Text style={ui.heading}>Set up your authenticator</Text><Text style={[ui.muted, { marginTop: 8, lineHeight: 20 }]}>Scan this code, or enter the setup key in your authenticator app. Keep the key private.</Text><View style={{ alignSelf: 'center', backgroundColor: 'white', padding: 8, marginVertical: 16 }}><SetupQr value={enrollment.totp.uri} /></View><Text style={ui.label}>Setup key</Text><Text selectable style={{ color: C.text, lineHeight: 22 }}>{enrollment.totp.secret}</Text><Text style={ui.label}>Authenticator code</Text><TextInput style={ui.input} value={code} onChangeText={value => setCode(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="one-time-code" accessibilityLabel="Authenticator code" placeholder="6-digit code" /><TouchableOpacity accessibilityRole="button" disabled={busy || disabled} onPress={verify} style={[ui.button, { marginTop: 16 }]}><Text style={ui.buttonText}>{busy ? 'Please wait...' : 'Verify and enable'}</Text></TouchableOpacity><TouchableOpacity accessibilityRole="button" disabled={busy || disabled} onPress={cancelEnrollment} style={[ui.outline, { marginTop: 8 }]}><Text>Cancel setup</Text></TouchableOpacity></> : <>
      {loading ? <Text style={ui.muted}>Loading...</Text> : factors.length ? <><Text style={ui.heading}>Your authenticators</Text>{factors.map(factor => <View key={factor.id} style={[ui.card, { marginTop: 10 }]}><Text style={{ color: C.text, fontWeight: '700' }}>{factor.friendly_name || 'Authenticator'}</Text>{!onboarding && <TouchableOpacity accessibilityRole="button" disabled={disabled} onPress={() => setRemoveId(factor.id)} style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' }}><Text style={{ color: '#a63429', fontWeight: '700' }}>Remove</Text></TouchableOpacity>}</View>)}</> : <Text style={[ui.muted, { marginBottom: 10 }]}>Two-factor authentication is not enabled.</Text>}
      {removeId ? <View style={[ui.card, { padding: 14 }]}><Text style={{ color: C.text, lineHeight: 20 }}>Remove this authenticator? If it is your last one, two-factor authentication will be turned off.</Text><TouchableOpacity accessibilityRole="button" disabled={busy || disabled} onPress={remove} style={[ui.button, { marginTop: 10 }]}><Text style={ui.buttonText}>Remove authenticator</Text></TouchableOpacity><TouchableOpacity accessibilityRole="button" disabled={busy || disabled} onPress={() => setRemoveId('')} style={[ui.outline, { marginTop: 8 }]}><Text>Cancel</Text></TouchableOpacity></View> : <TouchableOpacity accessibilityRole="button" disabled={busy || loading || disabled} onPress={start} style={[ui.outline, { marginTop: 10 }]}><Text style={{ color: C.green, fontWeight: '700' }}>{factors.length ? 'Add backup authenticator' : 'Set up an authenticator'}</Text></TouchableOpacity>}
      <Text style={[ui.muted, { lineHeight: 20, marginTop: 18 }]}>If you lose all authenticators, contact a trusted project administrator about identity verification and recovery.</Text>
    </>}
    {!!notice && <Text style={{ color: C.green, marginTop: 14, lineHeight: 20 }} accessibilityLiveRegion="polite">{notice}</Text>}{!!(error || continueError) && <Text style={ui.error} accessibilityLiveRegion="polite">{error || continueError}</Text>}
  </>
  if (embedded) return content
  return <KeyboardAvoidingView style={ui.page} behavior="padding" automaticOffset><KeyboardAwareScrollView bottomOffset={footerHeight + 16} keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.content, { paddingBottom: 24 }]}>{content}</KeyboardAwareScrollView>{onboarding && !enrollment && <View onLayout={event => setFooterHeight(event.nativeEvent.layout.height)} style={{ borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg, padding: 16, paddingBottom: keyboardOpen ? 10 : footerBottomPadding(insets.bottom) }}><View style={{ width: '100%', maxWidth: 588, alignSelf: 'center' }}><TouchableOpacity accessibilityRole="button" disabled={busy || loading || continueBusy} onPress={onContinue} style={ui.button}><Text style={ui.buttonText}>{factors.length ? 'Continue' : 'Skip for now'}</Text></TouchableOpacity></View></View>}</KeyboardAvoidingView>
}
