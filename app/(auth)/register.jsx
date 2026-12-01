import { useToast } from '../../components/Toast'
import { MotionPressable } from '../../components/MotionUI'
import { errorMessage } from '../../lib/errors'
import { useState } from 'react'
import { Text, TouchableOpacity } from 'react-native'
import { useRouter } from 'expo-router'
import { AuthDesign, AuthField, AuthNotice, authStyles } from '../../components/AuthDesign'
import { useUser } from '../../hooks/useUser'
import { validateSignup } from '../../lib/signup-validation'

export default function Register() {
  const router = useRouter(); const toast = useToast()
  const { register } = useUser()
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    setError('')
    let values
    try { values = validateSignup({ firstName, lastName, email, password, confirmPassword }) } catch (err) { setError(err.message); return }
    setLoading(true)
    try {
      await register(values.email, password, values.firstName, values.lastName)
      router.replace({ pathname: '/verify', params: { email: values.email } })
    } catch (err) { const message = errorMessage(err, 'Could not create your account. Please try again.'); setError(message); toast(message, 'error') }
    finally { setLoading(false) }
  }
  return <AuthDesign title="Join the community!" scene="signup" compact>
    <AuthField icon="person-outline" placeholder="First name" value={firstName} onChangeText={setFirstName} autoCapitalize="words" />
    <AuthField icon="person-outline" placeholder="Last name" value={lastName} onChangeText={setLastName} autoCapitalize="words" />
    <AuthField icon="mail-outline" placeholder="CVSU email" keyboardType="email-address" value={email} onChangeText={setEmail} />
    <AuthField icon="lock-closed-outline" placeholder="Password" password value={password} onChangeText={setPassword} />
    <AuthField icon="lock-closed-outline" placeholder="Confirm password" password value={confirmPassword} onChangeText={setConfirmPassword} />
    {!!error && <AuthNotice error>{error}</AuthNotice>}
    <MotionPressable style={authStyles.button} disabled={loading} onPress={submit} accessibilityRole="button"><Text style={authStyles.buttonText}>{loading ? 'Creating account…' : 'Create account'}</Text></MotionPressable>
    <Text style={authStyles.footer}>Already have an account? <Text style={authStyles.link} onPress={() => router.replace('/login')}>Log in</Text></Text>
  </AuthDesign>
}
