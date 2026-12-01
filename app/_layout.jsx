import { useEffect, useState } from 'react'
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native'
import { Stack } from 'expo-router'
import { NavigationBar } from 'expo-navigation-bar'
import { StatusBar } from 'expo-status-bar'
import { UserProvider } from '../contexts/UserContexts'
import { StartupLoading } from '../components/MotionUI'
import { ToastProvider } from '../components/Toast'
import { useFonts, Nunito_400Regular, Nunito_700Bold, Nunito_900Black } from '@expo-google-fonts/nunito'

const Rootlayout = () => {
    const [fontsLoaded, fontError] = useFonts({ Nunito_400Regular, Nunito_700Bold, Nunito_900Black })

    const [fontWaitExpired, setFontWaitExpired] = useState(false)
    useEffect(() => {
        const timeout = setTimeout(() => setFontWaitExpired(true), 5000)
        return () => clearTimeout(timeout)
    }, [])

    if (!fontsLoaded && !fontError && !fontWaitExpired) {
        return <StartupLoading />
    }

    return (
        <ToastProvider><UserProvider>
            <NavigationBar style="light" />
            <StatusBar style="auto" /> 
            <Stack screenOptions={{
                headerShown: false
            }}>
                
                <Stack.Screen name="(auth)" />
                <Stack.Screen name="(dashboard)" />
            </Stack>
        </UserProvider></ToastProvider>
    )
}

export default Rootlayout

export function ErrorBoundary({ retry }) {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#f9f6f1' }}><Text style={{ color: '#191d1c', fontSize: 20, fontWeight: '700', textAlign: 'center' }}>Something went wrong</Text><Text style={{ color: '#656963', textAlign: 'center', marginTop: 10 }}>Please try loading this screen again.</Text><TouchableOpacity onPress={retry} accessibilityRole="button" style={{ backgroundColor: '#205733', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 28, marginTop: 20 }}><Text style={{ color: 'white', fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>
}
