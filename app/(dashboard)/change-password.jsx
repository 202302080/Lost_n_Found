import PasswordChecklist from '../../components/PasswordChecklist'
import MfaSettings from '../../components/MfaSettings'
import { passwordError } from '../../lib/password-validation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { KeyboardAvoidingView, KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { PageHeader } from '../../components/AccountUI'
import { C, ui } from '../../components/AppUI'
import { MotionPressable } from '../../components/MotionUI'
import { useUser } from '../../hooks/useUser'
import { useKeyboardOcclusion } from '../../hooks/useKeyboardOcclusion'
import { errorMessage } from '../../lib/errors'
import { footerBottomPadding } from '../../lib/safeArea'
import { createTemporaryAuthClient, supabase } from '../../lib/supabase'

function PasswordField({ label, value, onChangeText, autoComplete }) {
  const [visible, setVisible] = useState(false)
  return <View>
    <Text style={ui.label}>{label}</Text>
    <View style={[ui.input, { flexDirection: 'row', alignItems: 'center', paddingVertical: 0, paddingRight: 2 }]}>
      <TextInput style={{ flex: 1, minHeight: 50, color: C.text }} value={value} onChangeText={onChangeText} secureTextEntry={!visible} autoCapitalize="none" autoCorrect={false} autoComplete={autoComplete} accessibilityLabel={label} />
      <TouchableOpacity onPress={() => setVisible(!visible)} accessibilityRole="button" accessibilityLabel={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={22} color={C.muted} /></TouchableOpacity>
    </View>
  </View>
}

export default function ChangePassword() {
  const router = useRouter()
  const { user, logout } = useUser()
  const insets = useSafeAreaInsets()
  const { keyboardOpen } = useKeyboardOcclusion()
  const [footerHeight, setFooterHeight] = useState(0)
  const [step, setStep] = useState('password')
  const [currentPassword, setCurrentPassword] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [code, setCode] = useState('')
  const [verified, setVerified] = useState(false)
  const [busy, setBusy] = useState(false)
  const [mfaBlocking, setMfaBlocking] = useState(false)
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  const busyRef = useRef(false)
  const client = useRef(null)
  const passwordStarted = !!(currentPassword || password || confirmation)
  const passwordReady = !!currentPassword && !!password && !passwordError(password) && password !== currentPassword && password === confirmation
  const showFooter = !mfaBlocking && (step === 'code' || passwordStarted || busy)
  const actionDisabled = busy || (step === 'password' && !passwordReady)
  if (!client.current) client.current = createTemporaryAuthClient()

  useEffect(() => () => { client.current?.auth.signOut({ scope: 'local' }).catch(() => {}) }, [])

  const goBack = useCallback(() => {
    if (busyRef.current) return
    if (step === 'code') {
      client.current.auth.signOut({ scope: 'local' }).catch(() => {})
      setVerified(false); setCode(''); setMessage(''); setNotice(''); setStep('password')
    } else if (router.canGoBack()) router.back()
    else router.replace('/(dashboard)/profile')
  }, [router, step])
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true })
    return () => subscription.remove()
  }, [goBack]))

  async function start() {
    if (busyRef.current) return
    setMessage(''); setNotice('')
    if (!currentPassword) return setMessage('Enter your current password.')
    const passwordProblem = passwordError(password)
    if (passwordProblem) return setMessage(passwordProblem)
    if (password === currentPassword) return setMessage('Choose a password different from your current password.')
    if (password !== confirmation) return setMessage('Your new passwords do not match.')
    if (!user?.email || !user?.id) return setMessage('Your account is unavailable. Please sign in again.')
    busyRef.current = true; setBusy(true)
    try {
      const { data, error } = await client.current.auth.signInWithPassword({ email: user.email, password: currentPassword })
      if (error) throw error
      if (data.user?.id !== user.id) throw new Error('Account mismatch')
      setCurrentPassword('')
      const { error: signOutError } = await client.current.auth.signOut({ scope: 'local' })
      if (signOutError) throw signOutError
      const { error: sendError } = await client.current.auth.resetPasswordForEmail(user.email)
      if (sendError) throw sendError
      setStep('code')
    } catch (error) {
      setMessage(error?.code === 'invalid_credentials' ? 'Your current password is incorrect.' : errorMessage(error, 'Could not start password verification. Please try again.'))
    } finally { busyRef.current = false; setBusy(false) }
  }

  async function resend() {
    if (busyRef.current || verified) return
    busyRef.current = true; setBusy(true); setMessage(''); setNotice('')
    try {
      const { error } = await client.current.auth.resetPasswordForEmail(user.email)
      if (error) throw error
      setCode(''); setNotice('A new code has been sent. Use the latest email.')
    } catch (error) { setMessage(errorMessage(error, 'Could not send another code. Please try again.')) }
    finally { busyRef.current = false; setBusy(false) }
  }

  async function confirm() {
    if (busyRef.current) return
    setMessage(''); setNotice('')
    if (!verified && !code.trim()) return setMessage('Enter the code from your email.')
    busyRef.current = true; setBusy(true)
    try {
      const { data: account, error: accountError } = await supabase.auth.getUser()
      if (accountError || account.user?.id !== user.id) throw new Error('Account changed')
      if (!verified) {
        const { data, error } = await client.current.auth.verifyOtp({ email: user.email, token: code.trim(), type: 'recovery' })
        if (error) throw error
        if (data.user?.id !== user.id) throw new Error('Account mismatch')
        setVerified(true); setCode('')
      }
      const { error } = await client.current.auth.updateUser({ password })
      if (error) throw error
      setPassword(''); setConfirmation('')
      // Password changes revoke other sessions; clear this device and its push registration too.
      try { await logout() } catch (_) { await supabase.auth.signOut({ scope: 'local' }) }
      router.replace({ pathname: '/login', params: { passwordReset: '1' } })
    } catch (error) {
      if (error?.code === 'session_not_found' || error?.name === 'AuthSessionMissingError') { setVerified(false); setCode('') }
      setMessage(errorMessage(error, 'Could not change your password. Please try again.'))
    } finally { busyRef.current = false; setBusy(false) }
  }

  return <KeyboardAvoidingView style={ui.page} behavior="padding" automaticOffset>
    <KeyboardAwareScrollView bottomOffset={(showFooter ? footerHeight : 0) + 16} keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.content, { paddingTop: 0, paddingBottom: 24 }]}>
      <PageHeader title={step === 'password' ? 'Change password' : 'Confirm your email'} onBack={goBack} />
      {step === 'password' ? <>
        <Text style={[ui.muted, { lineHeight: 21, marginBottom: 14 }]}>Enter your current password and choose a new one. We’ll send a code to your email to confirm it’s you.</Text>
        <PasswordField label="Current password" value={currentPassword} onChangeText={setCurrentPassword} autoComplete="current-password" />
        <PasswordField label="New password" value={password} onChangeText={setPassword} autoComplete="new-password" />
        <PasswordChecklist password={password} />
        <PasswordField label="Confirm new password" value={confirmation} onChangeText={setConfirmation} autoComplete="new-password" />
        {!!password && !!currentPassword && password === currentPassword && <Text style={ui.error}>Choose a password different from your current password.</Text>}
        {!!confirmation && confirmation !== password && <Text style={ui.error}>Your new passwords do not match.</Text>}
        <MfaSettings embedded disabled={busy} onBlockingChange={setMfaBlocking} />
      </> : <>
        <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}><Ionicons name="mail-outline" size={27} color={C.green} /></View>
        <Text style={[ui.heading, { fontSize: 20, marginBottom: 8 }]}>{verified ? 'Email confirmed' : 'Check your email'}</Text>
        <Text style={[ui.muted, { lineHeight: 21, marginBottom: 12 }]}>{verified ? 'Your email is confirmed. Try updating your password again.' : `Enter the password reset code sent to ${user?.email}. It confirms that you have access to this email.`}</Text>
        {!verified && <><Text style={ui.label}>Email code</Text><TextInput style={ui.input} value={code} onChangeText={value => setCode(value.replace(/\D/g, '').slice(0, 12))} keyboardType="number-pad" autoComplete="one-time-code" accessibilityLabel="Email verification code" placeholder="Enter code" /><TouchableOpacity disabled={busy} onPress={resend} accessibilityRole="button" style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' }}><Text style={{ color: C.green, fontWeight: '700' }}>Resend code</Text></TouchableOpacity></>}
        <Text style={[ui.muted, { lineHeight: 20, marginTop: 12 }]}>You’ll be asked to log in again after changing your password.</Text>
      </>}
      {!!message && <Text style={[ui.error, { marginTop: 12 }]} accessibilityLiveRegion="polite">{message}</Text>}
      {!!notice && <Text style={{ color: C.green, marginTop: 12 }} accessibilityLiveRegion="polite">{notice}</Text>}
    </KeyboardAwareScrollView>
    {showFooter && <View onLayout={event => setFooterHeight(event.nativeEvent.layout.height)} style={{ backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.line, paddingHorizontal: 16, paddingTop: 10, paddingBottom: keyboardOpen ? 10 : footerBottomPadding(insets.bottom) }}>
      <View style={{ width: '100%', maxWidth: 588, alignSelf: 'center' }}><MotionPressable style={[ui.button, actionDisabled && { backgroundColor: '#a4aaa5' }]} disabled={actionDisabled} onPress={step === 'password' ? start : confirm} accessibilityRole="button" accessibilityState={{ disabled: actionDisabled }}><Text style={ui.buttonText}>{busy ? 'Please wait...' : step === 'password' ? 'Send verification code' : 'Confirm and change password'}</Text></MotionPressable></View>
    </View>}
  </KeyboardAvoidingView>
}
