import { useEffect, useState } from 'react'
import { Text, TextInput, TouchableOpacity, View } from 'react-native'
import { KeyboardAwareScrollView, KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { C, ui } from './AppUI'
import { supabase } from '../lib/supabase'

export default function MfaChallenge({ onVerified }) {
  const insets = useSafeAreaInsets()
  const [factors, setFactors] = useState([]); const [factorId, setFactorId] = useState(''); const [code, setCode] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  async function load() {
    setBusy(true); setError('')
    try { const { data, error: err } = await supabase.auth.mfa.listFactors(); if (err) throw err; const available = data.totp.filter(item => item.status === 'verified'); setFactors(available); setFactorId(available[0]?.id || ''); if (!available.length) setError('No authenticator is available. Contact a trusted project administrator about account recovery.') }
    catch (_) { setError('Could not load your authenticators. Check your connection and try again.') } finally { setBusy(false) }
  }
  useEffect(() => { load() }, [])
  async function verify() {
    if (!factorId || !/^\d{6}$/.test(code)) return setError('Enter the 6-digit code from your authenticator.')
    setBusy(true); setError('')
    try { const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId, code }); if (err) throw err; await onVerified() }
    catch (_) { setError('Could not verify this code. Check it and try again.') } finally { setBusy(false) }
  }
  return <KeyboardAvoidingView style={[ui.page, { paddingTop: insets.top }]} behavior="padding" automaticOffset><KeyboardAwareScrollView bottomOffset={20} keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.content, { flexGrow: 1, justifyContent: 'center', paddingBottom: Math.max(24, insets.bottom + 16) }]}>
    <Text accessibilityRole="header" style={ui.title}>Verify your sign-in</Text><Text style={[ui.muted, { lineHeight: 22, marginTop: 12, marginBottom: 18 }]}>Enter the 6-digit code from your authenticator app. You can use a backup authenticator if you added one.</Text>
    {factors.length > 1 && <View style={{ gap: 8, marginBottom: 16 }}>{factors.map(factor => <TouchableOpacity key={factor.id} accessibilityRole="radio" accessibilityState={{ checked: factor.id === factorId }} onPress={() => setFactorId(factor.id)} style={[ui.outline, { borderColor: factor.id === factorId ? C.green : C.line }]}><Text>{factor.friendly_name || 'Authenticator'}</Text></TouchableOpacity>)}</View>}
    <Text style={ui.label}>Authenticator code</Text><TextInput style={ui.input} value={code} onChangeText={value => setCode(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="one-time-code" accessibilityLabel="Authenticator code" placeholder="6-digit code" />
    {!!error && <Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>}
    <TouchableOpacity accessibilityRole="button" disabled={busy || !factorId} onPress={verify} style={[ui.button, { marginTop: 16, opacity: busy || !factorId ? 0.6 : 1 }]}><Text style={ui.buttonText}>{busy ? 'Please wait...' : 'Verify'}</Text></TouchableOpacity>
    {!factorId && <TouchableOpacity accessibilityRole="button" onPress={load} disabled={busy} style={[ui.outline, { marginTop: 10 }]}><Text>Try again</Text></TouchableOpacity>}
    <Text style={[ui.muted, { lineHeight: 20, marginTop: 20 }]}>Lost access to all authenticators? Contact a trusted project administrator about identity verification and recovery.</Text>
    <TouchableOpacity accessibilityRole="button" onPress={() => supabase.auth.signOut()} style={[ui.outline, { marginTop: 16 }]}><Text>Sign out</Text></TouchableOpacity>
  </KeyboardAwareScrollView></KeyboardAvoidingView>
}
