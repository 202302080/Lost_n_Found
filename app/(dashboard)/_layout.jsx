import { View } from 'react-native'
import { Redirect, Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useUser } from '../../hooks/useUser'
import { C } from '../../components/AppUI'
import AccountLoadError from '../../components/AccountLoadError'
import { StartupLoading } from '../../components/MotionUI'
import { NotificationsProvider } from '../../contexts/NotificationsContext'
import { PostActionsProvider } from '../../contexts/PostActionsContext'

export default function DashboardLayout() {
  const { user, loading, sessionError, retrySession } = useUser()
  const insets = useSafeAreaInsets()
  if (loading) return <StartupLoading />
  if (sessionError) return <AccountLoadError retry={retrySession} />
  if (!user) return <Redirect href="/login" />
  return <NotificationsProvider><PostActionsProvider><View style={{ flex: 1, paddingTop: insets.top, backgroundColor: C.bg }}>
    <StatusBar style="dark" translucent backgroundColor="transparent" />
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
    </Stack>
  </View></PostActionsProvider></NotificationsProvider>
}
