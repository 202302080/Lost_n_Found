import { Stack } from 'expo-router'
import { NavigationBar } from 'expo-navigation-bar'
import { StatusBar } from 'expo-status-bar'
import { UserProvider } from '../contexts/UserContexts'
import { useFonts, Nunito_400Regular, Nunito_700Bold, Nunito_900Black } from '@expo-google-fonts/nunito'

const Rootlayout = () => {
    const [fontsLoaded, fontError] = useFonts({ Nunito_400Regular, Nunito_700Bold, Nunito_900Black })

    if (!fontsLoaded && !fontError) return null

    return (
        <UserProvider>
            <NavigationBar style="light" />
            <StatusBar style="auto" /> 
            <Stack screenOptions={{
                headerShown: false
            }}>
                
                <Stack.Screen name="(auth)" />
                <Stack.Screen name="(dashboard)" />
            </Stack>
        </UserProvider>
    )
}

export default Rootlayout
