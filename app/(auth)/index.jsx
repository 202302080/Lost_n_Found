import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { Redirect, useRouter } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useUser } from '../../hooks/useUser'
import AccountLoadError from '../../components/AccountLoadError'
import Wordmark from '../../components/Wordmark'
import { StartupLoading } from '../../components/MotionUI'
import { useState } from 'react'

import WelcomeHero from '../../assets/img/auth-welcome.png'

export default function Welcome() {
  const router = useRouter()
  const { user, loading, sessionError, retrySession } = useUser()
  const { height, width } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [panelHeight, setPanelHeight] = useState(0)
  const heroHeight = panelHeight ? Math.max(288, Math.round(height - panelHeight + 48)) : Math.max(288, Math.round(height - 307 - insets.bottom))
  const heroTop = insets.top + 4

  if (loading) return <StartupLoading />
  if (sessionError) return <AccountLoadError retry={retrySession} />
  if (user) return <Redirect href="/(dashboard)/feed" />

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.scroll} bounces={false}>
        <View style={[styles.page, { minHeight: height }]}>
          <View style={[styles.hero, { height: heroHeight, paddingTop: heroTop }]}>
            <Image source={WelcomeHero} resizeMode="cover" accessible={false} style={{ position: 'absolute', top: -Math.round(height * 0.08), width: Math.min(width, 600), height }} />
            <Wordmark size={38} />
          </View>

          <View onLayout={event => { const next = Math.ceil(event.nativeEvent.layout.height); setPanelHeight(previous => previous === next ? previous : next) }} style={[styles.panel, { paddingBottom: Math.max(insets.bottom + 16, 24) }]}>
            <View style={styles.headlineRow}>
              <View style={styles.raysLeft} accessibilityElementsHidden importantForAccessibility="no"><View style={styles.rayOne} /><View style={styles.rayTwo} /><View style={styles.rayThree} /></View>
              <Text style={styles.title}>Lost something?</Text>
              <View style={styles.raysRight} accessibilityElementsHidden importantForAccessibility="no"><View style={styles.rayOne} /><View style={styles.rayTwo} /><View style={styles.rayThree} /></View>
            </View>
            <Text style={styles.tagline}>Find what’s lost. Return what’s found.</Text>
            <Text style={styles.description}>Connect with the CVSU community to reunite people with their belongings.</Text>
            <Text style={styles.button} onPress={() => router.push('/register')} accessibilityRole="button">Get started</Text>
            <Text style={styles.account}>Already have an account?{'  '}
              <Text style={styles.login} onPress={() => router.push('/login')} accessibilityRole="link">Log in</Text>
            </Text>
          </View>
        </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff9f1' },
  loading: { flex: 1, backgroundColor: '#285d2c', alignItems: 'center', justifyContent: 'center' },
  scroll: { flexGrow: 1, alignItems: 'center' },
  page: { width: '100%', maxWidth: 600, backgroundColor: '#fff9f1' },
  hero: { alignItems: 'center', justifyContent: 'flex-start', overflow: 'hidden', backgroundColor: '#205a23' },
  panel: { marginTop: -48, backgroundColor: '#fff9f1', borderTopLeftRadius: 48, borderTopRightRadius: 48, paddingHorizontal: 24, paddingTop: 22, alignItems: 'center' },
  headlineRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  title: { color: '#14551e', fontFamily: 'Nunito_900Black', fontSize: 36, textAlign: 'center', letterSpacing: -0.5, flexShrink: 1 },
  raysLeft: { width: 28, height: 30, marginRight: 4 },
  raysRight: { width: 28, height: 30, marginLeft: 4, transform: [{ scaleX: -1 }] },
  rayOne: { position: 'absolute', width: 18, height: 5, borderRadius: 5, backgroundColor: '#ff921f', left: 1, top: 3, transform: [{ rotate: '30deg' }] },
  rayTwo: { position: 'absolute', width: 15, height: 5, borderRadius: 5, backgroundColor: '#ff921f', left: 0, top: 14, transform: [{ rotate: '4deg' }] },
  rayThree: { position: 'absolute', width: 13, height: 5, borderRadius: 5, backgroundColor: '#ff921f', left: 12, top: -3, transform: [{ rotate: '60deg' }] },
  tagline: { color: '#14551e', fontSize: 19, fontFamily: 'Nunito_900Black', textAlign: 'center', lineHeight: 26, marginTop: 8 },
  description: { color: '#625a52', textAlign: 'center', fontFamily: 'Nunito_400Regular', fontSize: 17, lineHeight: 24, maxWidth: 340, marginTop: 18, marginBottom: 22 },
  button: { overflow: 'hidden', width: '100%', maxWidth: 440, backgroundColor: '#12551c', color: '#fff', borderRadius: 40, fontFamily: 'Nunito_900Black', fontSize: 21, textAlign: 'center', paddingVertical: 16 },
  account: { color: '#625a52', fontFamily: 'Nunito_400Regular', fontSize: 16, textAlign: 'center', marginTop: 18 },
  login: { color: '#14551e', fontFamily: 'Nunito_900Black' },
})
