import { View } from 'react-native'
import { Redirect, Stack, usePathname } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useUser } from '../../hooks/useUser'
import { useIsAdmin } from '../../hooks/useIsAdmin'
import { C } from '../../components/AppUI'
import AccountLoadError from '../../components/AccountLoadError'
import { StartupLoading } from '../../components/MotionUI'
import { AccountStatusProvider, useAccountStatus } from '../../contexts/AccountStatusContext'
import { AdminStatusProvider } from '../../contexts/AdminStatusContext'
import { NotificationsProvider } from '../../contexts/NotificationsContext'
import { WalkthroughProvider } from '../../components/Walkthrough'
import { PostActionsProvider } from '../../contexts/PostActionsContext'

function DashboardStack() {
  const insets = useSafeAreaInsets()
  const { user } = useUser()
  const { ready, loading: adminLoading } = useIsAdmin()
  const { suspended, ready: statusReady } = useAccountStatus()
  const pathname = usePathname()
  // Wait for the first role and restriction checks so the member or admin views
  // do not flash before a suspended account is sent to its profile.
  if ((!ready && adminLoading) || !statusReady) return <StartupLoading />
  const onProfile = pathname === '/profile' || pathname === '/profile/'
  const onSetup = pathname === '/onboarding' || pathname === '/onboarding/'
  if (!suspended && !user.onboardingCompleted && !onSetup) return <Redirect href="/(dashboard)/onboarding" />
  if (suspended && !onProfile) return <Redirect href="/(dashboard)/(tabs)/profile" />
  return <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: C.bg }}>
    <StatusBar style="dark" translucent backgroundColor="transparent" />
    <WalkthroughProvider userId={user.id} enabled={!suspended && user.onboardingCompleted}><Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
    </Stack></WalkthroughProvider>
  </View>
}

export default function DashboardLayout() {
  const { user, loading, sessionError, retrySession } = useUser()
  if (loading) return <StartupLoading />
  if (sessionError) return <AccountLoadError retry={retrySession} />
  if (!user) return <Redirect href="/login" />
  return <AccountStatusProvider><NotificationsProvider><PostActionsProvider><AdminStatusProvider><DashboardStack /></AdminStatusProvider></PostActionsProvider></NotificationsProvider></AccountStatusProvider>
}
