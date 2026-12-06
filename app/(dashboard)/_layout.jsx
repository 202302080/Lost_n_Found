import { View } from 'react-native'
import { Redirect, Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useUser } from '../../hooks/useUser'
import { useIsAdmin } from '../../hooks/useIsAdmin'
import { C } from '../../components/AppUI'
import AccountLoadError from '../../components/AccountLoadError'
import { StartupLoading } from '../../components/MotionUI'
import { AdminStatusProvider } from '../../contexts/AdminStatusContext'
import { NotificationsProvider } from '../../contexts/NotificationsContext'
import { PostActionsProvider } from '../../contexts/PostActionsContext'

function DashboardStack() {
  const insets = useSafeAreaInsets()
  const { ready, loading: adminLoading } = useIsAdmin()
  // Wait for the first role check so administrators do not see the member tabs
  // flash before their own views appear. Later refreshes keep the current view.
  if (!ready && adminLoading) return <StartupLoading />
  return <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: C.bg }}>
    <StatusBar style="dark" translucent backgroundColor="transparent" />
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
    </Stack>
  </View>
}

export default function DashboardLayout() {
  const { user, loading, sessionError, retrySession } = useUser()
  if (loading) return <StartupLoading />
  if (sessionError) return <AccountLoadError retry={retrySession} />
  if (!user) return <Redirect href="/login" />
  return <NotificationsProvider><PostActionsProvider><AdminStatusProvider><DashboardStack /></AdminStatusProvider></PostActionsProvider></NotificationsProvider>
}
