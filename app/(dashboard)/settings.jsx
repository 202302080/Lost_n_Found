import { useState } from 'react'
import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native'
import { useRouter } from 'expo-router'
import Constants from 'expo-constants'
import { MenuRow, PageHeader, menuGroup } from '../../components/AccountUI'
import { ui } from '../../components/AppUI'
import { errorMessage } from '../../lib/errors'
import { useUser } from '../../hooks/useUser'
import { useNotifications } from '../../contexts/NotificationsContext'
import TermsModal from '../../components/TermsModal'

export default function Settings({ onBack, onEditProfile }) {
  const router = useRouter(); const { logout } = useUser(); const { pushState, pushBusy, enablePhoneNotifications, disablePhoneNotifications } = useNotifications()
  const [dialog, setDialog] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const [showTerms, setShowTerms] = useState(false)
  async function signOut() { setBusy(true); setError(''); try { await logout(); setDialog('') } catch (e) { setError(errorMessage(e, 'Could not log out. Check your connection and try again.')) } finally { setBusy(false) } }
  async function togglePhone() {
    setError('')
    try { if (pushState === 'enabled') await disablePhoneNotifications(); else await enablePhoneNotifications(); setDialog('') }
    catch (e) { const message = String(e?.message || ''); setError(/development build|project ID|Notifications are off|mobile app/.test(message) ? message : errorMessage(e, 'Could not update phone notifications. Please try again.')) }
  }
  const pushLabel = pushState === 'enabled' ? 'On' : pushState === 'checking' ? 'Checking...' : pushState === 'development-build-required' ? 'Requires a development build' : pushState === 'unsupported' ? 'Available in the mobile app' : 'Off'
  return <View style={ui.page}><ScrollView contentContainerStyle={[ui.content, { paddingTop: 0 }]}><PageHeader title="Settings" onBack={onBack || (() => router.replace('/(dashboard)/profile'))} /><View style={menuGroup}>
    <MenuRow icon="person-outline" title="Edit profile" onPress={onEditProfile || (() => router.push({ pathname: '/(dashboard)/edit-profile', params: { from: 'settings' } }))} />
    <MenuRow icon="notifications-outline" title="Phone notifications" subtitle={pushLabel} onPress={() => { setError(''); setDialog('notifications') }} />
    <MenuRow icon="shield-outline" title="Blocked users" onPress={() => router.push('/(dashboard)/blocked-users')} />
    <MenuRow icon="book-outline" title="Claiming guidance" onPress={() => setDialog('guidance')} />
    <MenuRow icon="document-text-outline" title="Terms and Conditions" onPress={() => setShowTerms(true)} />
    <MenuRow icon="information-circle-outline" title="About" subtitle={`Version ${Constants.expoConfig?.version || 'Unavailable'}`} onPress={() => router.push('/(dashboard)/about')} last />
  </View><View style={menuGroup}><MenuRow icon="log-out-outline" title="Log out" destructive last onPress={() => { setError(''); setDialog('logout') }} /></View></ScrollView>
  <TermsModal visible={showTerms} onClose={() => setShowTerms(false)} />
  <Modal transparent visible={!!dialog} animationType="fade" onRequestClose={() => setDialog('')}><View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#0008' }}><View style={[ui.card, { padding: 20 }]}>
    <Text style={ui.heading}>{dialog === 'logout' ? 'Log out?' : dialog === 'notifications' ? 'Phone notifications' : 'Claiming guidance'}</Text>
    <Text style={[ui.muted, { marginVertical: 14, lineHeight: 21 }]}>{dialog === 'logout' ? 'You will need to log in again to access your account.' : dialog === 'notifications' ? (pushState === 'enabled' ? 'Turn off phone alerts on this device? Your in-app notification inbox will still work.' : pushState === 'development-build-required' ? 'Phone alerts require a development build. In-app notifications remain available.' : 'Receive phone alerts for requests, handovers and messages. The alert will not include message contents.') : 'For a found item, ask the claimant to describe a detail not shown in the post. Arrange a safe handover, then both participants confirm it in Requests and handovers.'}</Text>
    {!!error && <Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>}
    {dialog === 'logout' && <TouchableOpacity style={ui.button} disabled={busy} onPress={signOut}><Text style={ui.buttonText}>{busy ? 'Logging out...' : 'Log out'}</Text></TouchableOpacity>}
    {dialog === 'notifications' && pushState !== 'development-build-required' && pushState !== 'unsupported' && <TouchableOpacity style={ui.button} disabled={pushBusy || pushState === 'checking'} onPress={togglePhone}><Text style={ui.buttonText}>{pushBusy ? 'Please wait...' : pushState === 'enabled' ? 'Turn off' : 'Enable notifications'}</Text></TouchableOpacity>}
    <TouchableOpacity style={[ui.outline, { marginTop: 10 }]} onPress={() => setDialog('')}><Text>{dialog === 'guidance' || dialog === 'notifications' && (pushState === 'development-build-required' || pushState === 'unsupported') ? 'Close' : 'Cancel'}</Text></TouchableOpacity>
  </View></View></Modal></View>
}
