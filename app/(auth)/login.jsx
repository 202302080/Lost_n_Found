import { useToast } from '../../components/Toast'
import { MotionPressable } from '../../components/MotionUI'
import { errorMessage } from '../../lib/errors'
import { useState } from 'react'
import { Text, TouchableOpacity, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { AuthDesign, AuthField, AuthNotice, authStyles } from '../../components/AuthDesign'
import { useUser } from '../../hooks/useUser'

export default function Login() {
  const router = useRouter(); const toast = useToast()
  const { passwordReset } = useLocalSearchParams()
  const { login } = useUser()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  async function submit() {
    setError(null)
    if (!email.trim() || !password) return setError({ message: 'Please fill in all fields.' })
    setLoading(true)
    try { await login(email, password); router.replace('/(dashboard)/feed') }
    catch (err) { const message = errorMessage(err, 'Could not sign in. Please try again.'); setError({ message, unverified: err.code === 'email_not_confirmed' }); toast(message, 'error') }
    finally { setLoading(false) }
  }
  return <AuthDesign title="Welcome back!">
    {passwordReset === '1' && <Text style={authStyles.message}>Password changed. You can now log in.</Text>}
    <AuthField icon="mail-outline" placeholder="Email address" keyboardType="email-address" value={email} onChangeText={setEmail} />
    <AuthField icon="lock-closed-outline" placeholder="Password" password value={password} onChangeText={setPassword} />
    {error && <View><AuthNotice error>{error.message}</AuthNotice>{error.unverified && <Text accessibilityRole="link" style={authStyles.link} onPress={() => router.push({ pathname: '/verify', params: { email: email.trim().toLowerCase() } })}>Verify your email</Text>}</View>}
    <Text accessibilityRole="link" style={[authStyles.link, authStyles.forgot]} onPress={() => router.push({ pathname: '/reset-password', params: { email: email.trim().toLowerCase() } })}>Forgot password?</Text>

    <MotionPressable style={authStyles.button} disabled={loading} onPress={submit} accessibilityRole="button"><Text style={authStyles.buttonText}>{loading ? 'Logging in…' : 'Log in'}</Text></MotionPressable>
    <Text style={authStyles.footer}>New here? <Text style={authStyles.link} onPress={() => router.replace('/register')}>Sign up</Text></Text>
  </AuthDesign>
}
