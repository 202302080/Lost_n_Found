import { Dimensions, ImageBackground, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useRouter } from 'expo-router'
import Wordmark from './Wordmark'

const KeyboardContext = createContext(null)

export function AuthDesign({ title, compact = false, children }) {
  const router = useRouter()
  const { height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  // Android can shrink the window when the keyboard opens; keep the artwork
  // at its original height and let the form scroll instead of squashing it.
  const deviceHeight = Platform.OS === 'android'
    ? Math.max(height, Dimensions.get('screen').height - insets.top - insets.bottom)
    : height
  const fullHeight = useRef(deviceHeight)
  if (deviceHeight > fullHeight.current) fullHeight.current = deviceHeight
  const scrollRef = useRef(null)
  const scrollY = useRef(0)
  const focusedInput = useRef(null)
  const keyboardTop = useRef(null)
  const pendingScroll = useRef(null)
  const [keyboardOverlap, setKeyboardOverlap] = useState(0)
  const heroHeight = Math.max(compact ? 230 : 260, Math.round(fullHeight.current - (compact ? 440 : 285) - insets.bottom))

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
      clearTimeout(pendingScroll.current)
    })
    return () => { show.remove(); hide.remove(); clearTimeout(pendingScroll.current) }
  }, [])

  const keyboardContext = { focus: input => { focusedInput.current = input; revealFocusedInput() } }
  return <View style={styles.screen}>
    <StatusBar style="light" />
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={scrollRef} contentContainerStyle={[styles.scroll, { paddingBottom: keyboardOverlap }]} keyboardShouldPersistTaps="handled" onScroll={event => { scrollY.current = event.nativeEvent.contentOffset.y }} scrollEventThrottle={16}>
        <View style={[styles.page, { minHeight: fullHeight.current }]}>
          <ImageBackground source={require('../assets/img/welcome-hero.png')} resizeMode="cover" style={[styles.hero, { height: heroHeight, paddingTop: insets.top + 4 }]}>
            <TouchableOpacity style={[styles.back, { top: insets.top + 8 }]} onPress={() => router.canGoBack() ? router.back() : router.replace('/')} accessibilityRole="button" accessibilityLabel="Go back">
              <Ionicons name="arrow-back" size={24} color="#fff8ec" />
            </TouchableOpacity>
            <Wordmark size={38} />
            <Text style={styles.heroTitle}>{title}</Text>
          </ImageBackground>
          <View style={[styles.panel, { paddingBottom: Math.max(insets.bottom + 20, 28) }]}><KeyboardContext.Provider value={keyboardContext}>{children}</KeyboardContext.Provider></View>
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
  screen: { flex: 1, backgroundColor: '#fff9f1' }, scroll: { flexGrow: 1, alignItems: 'center' }, page: { width: '100%', maxWidth: 600, backgroundColor: '#fff9f1' },
  hero: { flexShrink: 0, alignItems: 'center', justifyContent: 'flex-start', overflow: 'hidden', paddingBottom: 30 },
  back: { position: 'absolute', left: 18, zIndex: 1, padding: 8 },
  heroTitle: { position: 'absolute', bottom: 52, color: '#fff8ec', fontFamily: 'Nunito_900Black', fontSize: 27, textAlign: 'center', paddingHorizontal: 12 },
  panel: { marginTop: -42, backgroundColor: '#fff9f1', borderTopLeftRadius: 42, borderTopRightRadius: 42, paddingHorizontal: 24, paddingTop: 28 },
  field: { flexShrink: 0, marginBottom: 10, borderRadius: 25, backgroundColor: '#f3ede4', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
  input: { flex: 1, minWidth: 0, color: '#292622', fontFamily: Platform.OS === 'android' ? 'sans-serif' : 'Nunito_400Regular', fontSize: 15, paddingVertical: 0, paddingHorizontal: 12, textAlignVertical: 'center', includeFontPadding: false },
})
