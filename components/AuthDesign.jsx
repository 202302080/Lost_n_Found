import { Dimensions, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useRouter } from 'expo-router'
import Wordmark from './Wordmark'
import { AUTH_ART, AUTH_SPLIT_ART_SHARE, AUTH_WORDMARK_SIZE, AuthHero, authHeroLayout, isAuthSplit } from './AuthHero'

const KeyboardContext = createContext(null)
const PANEL_OVERLAP = 42

export function AuthDesign({ title, scene = 'login', compact = false, onBack, children }) {
  const router = useRouter()
  const { height, width } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  // Android can shrink the window when the keyboard opens; keep the artwork
  // at its original height and let the form scroll instead of squashing it.
  const deviceHeight = Platform.OS === 'android'
    ? Math.max(height, Dimensions.get('screen').height - insets.top - insets.bottom)
    : height
  const fullHeight = useRef(deviceHeight)
  const lastWidth = useRef(width)
  // A width change means rotation (the keyboard only changes height): start over.
  if (width !== lastWidth.current) { lastWidth.current = width; fullHeight.current = deviceHeight }
  if (deviceHeight > fullHeight.current) fullHeight.current = deviceHeight
  const scrollRef = useRef(null)
  const scrollY = useRef(0)
  const focusedInput = useRef(null)
  const keyboardTop = useRef(null)
  const pendingScroll = useRef(null)
  const measuredPanel = useRef(0)
  const [panelHeight, setPanelHeight] = useState(0)
  const [keyboardOverlap, setKeyboardOverlap] = useState(0)
  const [layoutHeight, setLayoutHeight] = useState(0)
  function onScreenLayout(event) {
    // Use the latest measurement (rotation can briefly report the old height),
    // but ignore the shrink while the keyboard is open so the art doesn't jump.
    if (keyboardTop.current != null) return
    const next = Math.ceil(event.nativeEvent.layout.height)
    setLayoutHeight(previous => previous === next ? previous : next)
  }
  const split = isAuthSplit(width, fullHeight.current)
  const splitHeight = layoutHeight || fullHeight.current
  const desiredHeroHeight = split
    ? splitHeight // not panelHeight: the panel stretches to the art, so that would never shrink back
    : panelHeight
      ? Math.max(260, Math.round(fullHeight.current - panelHeight + PANEL_OVERLAP))
      : Math.max(260, Math.round(fullHeight.current - (compact ? 440 : 285) - insets.bottom))
  const art = AUTH_ART[scene] || AUTH_ART.login
  const hero = authHeroLayout({ art, desiredHeight: desiredHeroHeight, screenWidth: width, insetTop: insets.top, overlap: split ? 24 : PANEL_OVERLAP, fixedWidth: split ? width * AUTH_SPLIT_ART_SHARE : undefined })
  const panelStyle = split
    ? [styles.panel, styles.panelSplit, { minHeight: splitHeight, paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom + 24, 28), paddingRight: insets.right + 32 }]
    : [styles.panel, { paddingBottom: Math.max(insets.bottom + 20, 28) }]

  function revealFocusedInput() {
    clearTimeout(pendingScroll.current)
    pendingScroll.current = setTimeout(() => {
      if (keyboardTop.current == null) return
      focusedInput.current?.measureInWindow((_x, y, _width, inputHeight) => {
        const overlap = y + inputHeight + 20 - keyboardTop.current
        if (overlap > 0) scrollRef.current?.scrollTo({ y: scrollY.current + overlap, animated: true })
      })
    }, 120)
  }

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', event => {
      keyboardTop.current = event.endCoordinates.screenY
      // Some Android devices overlay the keyboard instead of resizing the window.
      setKeyboardOverlap(Platform.OS === 'android' ? Math.max(0, Dimensions.get('window').height - event.endCoordinates.screenY) : 0)
      revealFocusedInput()
    })
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      keyboardTop.current = null
      setKeyboardOverlap(0)
      if (measuredPanel.current) setPanelHeight(measuredPanel.current)
      clearTimeout(pendingScroll.current)
    })
    return () => { show.remove(); hide.remove(); clearTimeout(pendingScroll.current) }
  }, [])

  const keyboardContext = { focus: input => { focusedInput.current = input; revealFocusedInput() } }
  return <View style={styles.screen} onLayout={onScreenLayout}>
    <StatusBar style="light" />
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={scrollRef} contentContainerStyle={[styles.scroll, { paddingBottom: keyboardOverlap }]} keyboardShouldPersistTaps="handled" onScroll={event => { scrollY.current = event.nativeEvent.contentOffset.y }} scrollEventThrottle={16}>
        <View style={[styles.page, split ? styles.pageSplit : null, { width: split ? width : hero.columnWidth, minHeight: split ? splitHeight : fullHeight.current }]}>
          <AuthHero art={art} layout={hero} insetTop={insets.top} style={split ? { width: hero.columnWidth } : null}>
            <TouchableOpacity style={[styles.back, { top: insets.top + 6 }]} hitSlop={6} onPress={onBack || (() => router.canGoBack() ? router.back() : router.replace('/'))} accessibilityRole="button" accessibilityLabel="Go back">
              <Ionicons name="chevron-back" size={24} color="#fff8ec" />
            </TouchableOpacity>
            <Wordmark size={AUTH_WORDMARK_SIZE} />
          </AuthHero>
          <View onLayout={event => { const next = Math.ceil(event.nativeEvent.layout.height); measuredPanel.current = next; if (keyboardTop.current == null) setPanelHeight(previous => previous === next ? previous : next) }} style={panelStyle}><View style={styles.panelContent}><Text style={styles.panelTitle}>{title}</Text><KeyboardContext.Provider value={keyboardContext}>{children}</KeyboardContext.Provider></View></View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </View>
}

export function AuthField({ icon, password, ...props }) {
  const [visible, setVisible] = useState(false)
  const inputRef = useRef(null)
  const keyboard = useContext(KeyboardContext)
  const { fontScale } = useWindowDimensions()
  const fieldHeight = Math.max(54, Math.ceil(24 * fontScale) + 24)
  return <View style={[styles.field, { height: fieldHeight }]}>
    <Ionicons name={icon} size={21} color="#70685f" />
    <TextInput ref={inputRef} autoCapitalize="none" autoCorrect={false} {...props} onFocus={event => { keyboard?.focus(inputRef.current); props.onFocus?.(event) }} style={[styles.input, { height: fieldHeight }]} placeholderTextColor="#746e68" secureTextEntry={password && !visible} />
    {password && <TouchableOpacity onPress={() => setVisible(!visible)} accessibilityRole="button" accessibilityLabel={visible ? 'Hide password' : 'Show password'} hitSlop={10}><Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={22} color="#70685f" /></TouchableOpacity>}
  </View>
}

export function AuthNotice({ children, error = false }) {
  return <View accessibilityLiveRegion="polite" style={[styles.notice, error ? styles.noticeError : styles.noticeSuccess]}>
    <Ionicons name={error ? 'alert-circle-outline' : 'checkmark-circle-outline'} size={20} color={error ? '#a63429' : '#245c36'} />
    <Text style={[styles.noticeText, { color: error ? '#a63429' : '#245c36' }]}>{children}</Text>
  </View>
}

export const authStyles = StyleSheet.create({
  button: { backgroundColor: '#14551e', borderRadius: 32, alignItems: 'center', justifyContent: 'center', minHeight: 54, marginTop: 18 },
  buttonText: { color: '#fff9f1', fontSize: 20, fontFamily: 'Nunito_900Black' },
  link: { color: '#14551e', fontSize: 15, fontFamily: 'Nunito_900Black' },
  forgot: { alignSelf: 'flex-end', paddingVertical: 8 },
  footer: { textAlign: 'center', color: '#625a52', fontSize: 15, fontFamily: 'Nunito_400Regular', marginTop: 22 },
  error: { color: '#b42318', fontSize: 14, marginVertical: 8 },
  message: { color: '#14551e', fontFamily: 'Nunito_700Bold', fontSize: 14, marginVertical: 8 },
  instructions: { color: '#625a52', fontFamily: 'Nunito_400Regular', fontSize: 15, lineHeight: 21, marginBottom: 16 },
  secondaryRow: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', marginTop: 18 },
  secondaryText: { color: '#625a52', fontFamily: 'Nunito_400Regular', fontSize: 15 },
})
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff9f1' }, scroll: { flexGrow: 1, alignItems: 'center' }, page: { backgroundColor: '#fff9f1' },
  back: { position: 'absolute', left: 14, zIndex: 1, padding: 10 },
  panelTitle: { color: '#14551e', fontFamily: 'Nunito_900Black', fontSize: 25, textAlign: 'center', marginBottom: 18 },
  panelContent: { width: '100%', maxWidth: 560, alignSelf: 'center' },
  pageSplit: { flexDirection: 'row', alignItems: 'stretch' },
  panelSplit: { flex: 1, marginTop: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0, paddingHorizontal: 32, justifyContent: 'center' },
  panel: { marginTop: -PANEL_OVERLAP, backgroundColor: '#fff9f1', borderTopLeftRadius: 42, borderTopRightRadius: 42, paddingHorizontal: 24, paddingTop: 28 },
  field: { flexShrink: 0, marginBottom: 10, borderRadius: 25, backgroundColor: '#f3ede4', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
  input: { flex: 1, minWidth: 0, color: '#292622', fontFamily: Platform.OS === 'android' ? 'sans-serif' : 'Nunito_400Regular', fontSize: 15, paddingVertical: 0, paddingHorizontal: 12, textAlignVertical: 'center', includeFontPadding: false },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, marginTop: 2, marginBottom: 6 },
  noticeError: { backgroundColor: '#fbe4df' },
  noticeSuccess: { backgroundColor: '#e5efdf' },
  noticeText: { flex: 1, fontFamily: 'Nunito_400Regular', fontSize: 14, lineHeight: 20 },
})
