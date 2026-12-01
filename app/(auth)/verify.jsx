import { useToast } from '../../components/Toast'
import { MotionPressable } from '../../components/MotionUI'
import { errorMessage } from '../../lib/errors'
import { useState } from 'react'
import { Text, TouchableOpacity, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { AuthDesign, AuthField, AuthNotice, authStyles } from '../../components/AuthDesign'
import { supabase } from '../../lib/supabase'
import { normalizeCvsuEmail } from '../../lib/signup-validation'

export default function Verify() {
  const params = useLocalSearchParams()
  const router = useRouter(); const toast = useToast()
  const [email, setEmail] = useState(typeof params.email === 'string' ? params.email : '')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)

  async function verify() {
    setMessage(null)
    if (!code.trim()) return setMessage({ error: true, text: 'Enter your verification code.' })
    setBusy(true)
    try {
      const { error } = await supabase.auth.verifyOtp({ email: normalizeCvsuEmail(email), token: code.trim(), type: 'signup' })
      if (error) throw error
      router.replace('/(dashboard)/feed'); toast('Email verified.')
    } catch (error) { const text = errorMessage(error, 'Unable to verify or resend the code. Please try again.'); setMessage({ error: true, text }); toast(text, 'error') }
    finally { setBusy(false) }
  }
  async function resend() {
    setMessage(null); setBusy(true)
    try {
      const { error } = await supabase.auth.resend({ type: 'signup', email: normalizeCvsuEmail(email) })
      if (error) throw error
      setMessage({ text: 'Check your CVSU inbox for the verification code.' }); toast('If eligible, a verification code has been sent.')
    } catch (error) { const text = errorMessage(error, 'Unable to verify or resend the code. Please try again.'); setMessage({ error: true, text }); toast(text, 'error') }
    finally { setBusy(false) }
  }
  return <AuthDesign title="Verify your email" scene="verify">
    <Text style={authStyles.instructions}>Enter your CVSU email and verification code. If you already have an account, log in instead.</Text>
    <AuthField icon="mail-outline" placeholder="CVSU email" keyboardType="email-address" value={email} onChangeText={setEmail} />
    <AuthField icon="key-outline" placeholder="Verification code" keyboardType="number-pad" value={code} onChangeText={setCode} />
    {message && <AuthNotice error={message.error}>{message.text}</AuthNotice>}

    <MotionPressable style={authStyles.button} disabled={busy} onPress={verify} accessibilityRole="button"><Text style={authStyles.buttonText}>{busy ? 'Please wait…' : 'Verify email'}</Text></MotionPressable>
    <View style={authStyles.secondaryRow}><Text style={authStyles.secondaryText}>Didn't get a code? </Text><Text accessibilityRole="button" disabled={busy} onPress={resend} style={authStyles.link}>Resend code</Text></View>
    <Text style={authStyles.footer}>Already verified? <Text accessibilityRole="link" onPress={() => router.replace('/login')} style={authStyles.link}>Log in</Text></Text>
  </AuthDesign>
}
