import PasswordChecklist from '../../components/PasswordChecklist'
import { passwordError } from '../../lib/password-validation'
import { useToast } from '../../components/Toast'
import { MotionPressable } from '../../components/MotionUI'
import { errorMessage } from '../../lib/errors'
import { useState } from 'react'
import { Text, TouchableOpacity } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { AuthDesign, AuthField, AuthNotice, authStyles } from '../../components/AuthDesign'
import { supabase } from '../../lib/supabase'
import { normalizeCvsuEmail } from '../../lib/signup-validation'

export default function ResetPassword() {
  const params = useLocalSearchParams()
  const router = useRouter(); const toast = useToast()
  const [email, setEmail] = useState(typeof params.email === 'string' ? params.email : '')
  const [step, setStep] = useState('email')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)

  async function sendCode() {
    setMessage(null)
    let normalized
    try { normalized = normalizeCvsuEmail(email) } catch (error) { setMessage({ error: true, text: error.message }); return }
    setBusy(true)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalized)
      if (error) throw error
      setEmail(normalized)
      if (step === 'code') toast('If an account exists, another recovery code has been sent.')
      setStep('code')
    } catch (error) { const text = errorMessage(error, 'Could not send a recovery code. Please try again.'); setMessage({ error: true, text }); toast(text, 'error') }
    finally { setBusy(false) }
  }

  async function verifyCode() {
    setMessage(null)
    if (!code.trim()) return setMessage({ error: true, text: 'Enter your recovery code.' })
    setBusy(true)
    try {
      const { error } = await supabase.auth.verifyOtp({ email, token: code.trim(), type: 'recovery' })
      if (error) throw error
      setStep('password')
    } catch (error) { const text = errorMessage(error, 'Could not verify your code. Please try again.'); setMessage({ error: true, text }); toast(text, 'error') }
    finally { setBusy(false) }
  }

  async function savePassword() {
    setMessage(null)
    const passwordProblem = passwordError(password)
    if (passwordProblem) return setMessage({ error: true, text: passwordProblem })
    if (password !== confirmPassword) return setMessage({ error: true, text: 'Passwords do not match.' })
    setBusy(true)
    try {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) throw error
      const { error: signOutError } = await supabase.auth.signOut()
      if (signOutError) { setMessage({ error: true, text: 'Your password was changed, but we could not log you out. Please log out manually.' }); return }
      router.replace({ pathname: '/login', params: { passwordReset: '1' } })
    } catch (error) {
      if (error?.code === 'session_not_found' || error?.name === 'AuthSessionMissingError') setStep('email')
      const text = errorMessage(error, 'Could not update your password. Please try again.'); setMessage({ error: true, text }); toast(text, 'error')
    }
    finally { setBusy(false) }
  }

  function goBack() {
    if (step === 'code') { setStep('email'); setCode(''); setMessage(null); return }
    if (params.from === 'profile') router.replace('/(dashboard)/profile')
    else if (params.from === 'edit-profile') router.replace('/(dashboard)/edit-profile')
    else router.replace('/login')
  }

  return <AuthDesign title={step === 'email' ? 'Forgot password?' : step === 'code' ? 'Verify your code' : 'Create a new password'} scene={step === 'email' ? 'recovery' : step} compact onBack={goBack}>
    {step === 'email' ? <>
      <Text style={authStyles.instructions}>Enter your CVSU email and we will send you a recovery code.</Text>
      <AuthField icon="mail-outline" placeholder="CVSU email" keyboardType="email-address" value={email} onChangeText={setEmail} />
      {message && <AuthNotice error={message.error}>{message.text}</AuthNotice>}
      <MotionPressable style={authStyles.button} disabled={busy} onPress={sendCode} accessibilityRole="button"><Text style={authStyles.buttonText}>{busy ? 'Sending...' : 'Send code'}</Text></MotionPressable>

    </> : step === 'code' ? <>
      <Text style={authStyles.instructions}>If an account exists for {email}, a recovery code has been sent. Enter it below.</Text>
      <AuthField icon="key-outline" placeholder="Recovery code" keyboardType="number-pad" value={code} onChangeText={setCode} />
      <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={sendCode} style={{ alignSelf: 'flex-end', paddingVertical: 8, marginBottom: 8 }}><Text style={authStyles.link}>Resend code</Text></TouchableOpacity>
      {message && <AuthNotice error={message.error}>{message.text}</AuthNotice>}
      <MotionPressable style={authStyles.button} disabled={busy} onPress={verifyCode} accessibilityRole="button"><Text style={authStyles.buttonText}>{busy ? 'Verifying...' : 'Verify code'}</Text></MotionPressable>

    </> : <>
      <PasswordChecklist password={password} />
      <AuthField icon="lock-closed-outline" placeholder="New password" password value={password} onChangeText={setPassword} />
      <AuthField icon="lock-closed-outline" placeholder="Confirm password" password value={confirmPassword} onChangeText={setConfirmPassword} />
      {message && <AuthNotice error={message.error}>{message.text}</AuthNotice>}
      <MotionPressable style={authStyles.button} disabled={busy} onPress={savePassword} accessibilityRole="button"><Text style={authStyles.buttonText}>{busy ? 'Please wait...' : 'Update password'}</Text></MotionPressable>

    </>}
    <Text style={authStyles.footer}><Text accessibilityRole="link" onPress={() => params.from === 'profile' ? router.replace('/(dashboard)/profile') : params.from === 'edit-profile' ? router.replace('/(dashboard)/edit-profile') : router.replace('/login')} style={authStyles.link}>{params.from === 'profile' ? 'Back to profile' : params.from === 'edit-profile' ? 'Back to edit profile' : 'Back to log in'}</Text></Text>
  </AuthDesign>
}
