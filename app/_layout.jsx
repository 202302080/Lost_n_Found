import { useEffect, useState } from 'react'
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native'
import { Stack, useRouter } from 'expo-router'
import { NavigationBar } from 'expo-navigation-bar'
import { StatusBar } from 'expo-status-bar'
import MfaChallenge from '../components/MfaChallenge'
import { useUser } from '../hooks/useUser'
import { UserProvider } from '../contexts/UserContexts'
import { StartupLoading } from '../components/MotionUI'
import { ToastProvider } from '../components/Toast'
import { useFonts, Nunito_400Regular, Nunito_700Bold, Nunito_900Black } from '@expo-google-fonts/nunito'
import { Asset } from 'expo-asset'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNetworkState } from 'expo-network'

const Rootlayout = () => {
    const [fontsLoaded, fontError] = useFonts({ Nunito_400Regular, Nunito_700Bold, Nunito_900Black })

    const [fontWaitExpired, setFontWaitExpired] = useState(false)
    useEffect(() => {
        // Warm the bundled header image before the profile page is opened.
        Asset.fromModule(require('../assets/img/logo.png')).downloadAsync().catch(() => {})
        const timeout = setTimeout(() => setFontWaitExpired(true), 5000)
        return () => clearTimeout(timeout)
    }, [])

    if (!fontsLoaded && !fontError && !fontWaitExpired) {
        return <StartupLoading />
    }

    return (
        <KeyboardProvider statusBarTranslucent><SafeAreaProvider><ToastProvider><UserProvider>
            <AppContent />
        </UserProvider></ToastProvider></SafeAreaProvider></KeyboardProvider>
    )
}


function AppContent() {
    const { mfaRequired, retrySession } = useUser()
    const network = useNetworkState()
    const insets = useSafeAreaInsets()
    const offline = network.isConnected === false || network.isInternetReachable === false
    const router = useRouter()
    async function finishMfa() { await retrySession(); router.replace('/(dashboard)/feed') }
    return <View style={{ flex: 1 }}><NavigationBar style="light" /><StatusBar style="auto" translucent backgroundColor="transparent" />{offline && <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ paddingTop: insets.top + 8, paddingBottom: 8, paddingHorizontal: 16, alignItems: 'center', backgroundColor: '#383d39' }}><Text style={{ color: 'white', fontWeight: '700' }}>No internet connection</Text></View>}<View style={{ flex: 1, display: mfaRequired ? 'none' : 'flex' }} accessibilityElementsHidden={mfaRequired} importantForAccessibility={mfaRequired ? 'no-hide-descendants' : 'auto'}><Stack screenOptions={{ headerShown: false }}><Stack.Screen name="(auth)" /><Stack.Screen name="(dashboard)" /></Stack></View>{mfaRequired && <MfaChallenge onVerified={finishMfa} />}</View>
}

export default Rootlayout

export function ErrorBoundary({ retry }) {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#f9f6f1' }}><Text style={{ color: '#191d1c', fontSize: 20, fontWeight: '700', textAlign: 'center' }}>Something went wrong</Text><Text style={{ color: '#656963', textAlign: 'center', marginTop: 10 }}>Please try loading this screen again.</Text><TouchableOpacity onPress={retry} accessibilityRole="button" style={{ backgroundColor: '#205733', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 28, marginTop: 20 }}><Text style={{ color: 'white', fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>
}
