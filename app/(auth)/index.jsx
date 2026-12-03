import { useState } from 'react'
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { Redirect, useRouter } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useUser } from '../../hooks/useUser'
import AccountLoadError from '../../components/AccountLoadError'
import Wordmark from '../../components/Wordmark'
import AuthStatusBar from '../../components/AuthStatusBar'
import { AUTH_ART, AUTH_SPLIT_ART_SHARE, AuthHero, authHeroLayout, isAuthSplit } from '../../components/AuthHero'
import { StartupLoading } from '../../components/MotionUI'

const PANEL_OVERLAP = 48

export default function Welcome() {
  const router = useRouter()
  const { user, loading, sessionError, retrySession } = useUser()
  const { height, width } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [panelHeight, setPanelHeight] = useState(0)
  const [layoutHeight, setLayoutHeight] = useState(0)
  function onScreenLayout(event) {
    // Use the latest measurement: rotation can briefly report the old height.
    const next = Math.ceil(event.nativeEvent.layout.height)
    setLayoutHeight(previous => previous === next ? previous : next)
  }
  const split = isAuthSplit(width, height)
  const splitHeight = layoutHeight || height
  const desiredHeroHeight = split
    ? splitHeight // not panelHeight: the panel stretches to the art, so that would never shrink back
    : panelHeight ? Math.max(288, Math.round(height - panelHeight + PANEL_OVERLAP)) : Math.max(288, Math.round(height - 307 - insets.bottom))
  const hero = authHeroLayout({ art: AUTH_ART.welcome, desiredHeight: desiredHeroHeight, screenWidth: width, insetTop: insets.top, overlap: split ? 24 : PANEL_OVERLAP, fixedWidth: split ? width * AUTH_SPLIT_ART_SHARE : undefined })
  const panelStyle = split
    ? [styles.panel, styles.panelSplit, { minHeight: splitHeight, paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom + 24, 28), paddingRight: insets.right + 32 }]
    : [styles.panel, { paddingBottom: Math.max(insets.bottom + 16, 24) }]

  if (loading) return <StartupLoading />
  if (sessionError) return <AccountLoadError retry={retrySession} />
  if (user) return <Redirect href="/(dashboard)/feed" />

  return (
    <View style={styles.screen} onLayout={onScreenLayout}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.scroll} bounces={false}>
        <View style={[styles.page, split ? styles.pageSplit : null, { width: split ? width : hero.columnWidth, minHeight: split ? splitHeight : height }]}>
          <AuthHero art={AUTH_ART.welcome} layout={hero} insetTop={insets.top} style={split ? { width: hero.columnWidth } : null}>
            <Wordmark size={hero.logo.size} />
          </AuthHero>

          <View onLayout={event => { const next = Math.ceil(event.nativeEvent.layout.height); setPanelHeight(previous => previous === next ? previous : next) }} style={panelStyle}>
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
      <AuthStatusBar art={AUTH_ART.welcome} layout={hero} inset={insets.top} split={split} />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff9f1' },
  loading: { flex: 1, backgroundColor: '#285d2c', alignItems: 'center', justifyContent: 'center' },
  scroll: { flexGrow: 1, alignItems: 'center' },
  page: { backgroundColor: '#fff9f1' },
  pageSplit: { flexDirection: 'row', alignItems: 'stretch' },
  panelSplit: { flex: 1, marginTop: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0, paddingHorizontal: 32, justifyContent: 'center' },
  panel: { marginTop: -PANEL_OVERLAP, backgroundColor: '#fff9f1', borderTopLeftRadius: 48, borderTopRightRadius: 48, paddingHorizontal: 24, paddingTop: 22, alignItems: 'center' },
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
