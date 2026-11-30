import { errorMessage } from '../../lib/errors'
import { useState } from 'react'
import { Text, TouchableOpacity, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { AuthDesign, AuthField, authStyles } from '../../components/AuthDesign'
import { supabase } from '../../lib/supabase'
import { normalizeCvsuEmail } from '../../lib/signup-validation'

export default function ResetPassword() {
  const params = useLocalSearchParams()
  const router = useRouter()
  const [email, setEmail] = useState(typeof params.email === 'string' ? params.email : '')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [verified, setVerified] = useState(false)
  const [message, setMessage] = useState(null)

  async function sendCode() {
    setMessage(null); setBusy(true)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalizeCvsuEmail(email))
      if (error) throw error
      setMessage({ text: 'If this account exists, a recovery code will be sent to your email.' })
    } catch (error) { setMessage({ error: true, text: errorMessage(error, 'Could not complete this request. Please try again.') }) }
    finally { setBusy(false) }
  }
  async function savePassword() {
    setMessage(null)
    if (!verified && !code.trim()) return setMessage({ error: true, text: 'Enter your recovery code.' })
    if (password.length < 8) return setMessage({ error: true, text: 'Use a password of at least 8 characters.' })
    setBusy(true)
    try {
      if (!verified) {
        const { error } = await supabase.auth.verifyOtp({ email: normalizeCvsuEmail(email), token: code.trim(), type: 'recovery' })
        if (error) throw error
        setVerified(true)
      }
      const { error } = await supabase.auth.updateUser({ password })
      if (error) throw error
      const { error: signOutError } = await supabase.auth.signOut()
      if (signOutError) { setMessage({ text: 'Your password was changed, but we could not log you out. Please log out manually.' }); return }
      router.replace({ pathname: '/login', params: { passwordReset: '1' } })
    } catch (error) { setMessage({ error: true, text: errorMessage(error, 'Could not complete this request. Please try again.') }) }
    finally { setBusy(false) }
  }
  return <AuthDesign title="Reset your password" compact>
    <Text style={authStyles.instructions}>Request a recovery code using your CVSU email, then choose a new password.</Text>
    <AuthField icon="mail-outline" placeholder="CVSU email" keyboardType="email-address" value={email} onChangeText={setEmail} editable={!verified} />
    {!verified && <View style={authStyles.secondaryRow}><Text accessibilityRole="button" disabled={busy} onPress={sendCode} style={authStyles.link}>Send recovery code</Text></View>}
    <AuthField icon="key-outline" placeholder="Recovery code" keyboardType="number-pad" value={code} onChangeText={setCode} editable={!verified} />
    <AuthField icon="lock-closed-outline" placeholder="New password" password value={password} onChangeText={setPassword} />
    {message && <Text accessibilityLiveRegion="polite" style={message.error ? authStyles.error : authStyles.message}>{message.text}</Text>}
    <TouchableOpacity style={authStyles.button} disabled={busy} onPress={savePassword} accessibilityRole="button"><Text style={authStyles.buttonText}>{busy ? 'Please wait…' : 'Change password'}</Text></TouchableOpacity>
    <Text style={authStyles.footer}>Remembered your password? <Text accessibilityRole="link" onPress={() => router.replace('/login')} style={authStyles.link}>Log in</Text></Text>
  </AuthDesign>
}
