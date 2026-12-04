import { useCallback, useEffect, useRef, useState } from 'react'
import { Animated, Dimensions, Keyboard, Modal, PanResponder, Platform, Pressable, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { C, ui } from './AppUI'
import { footerBottomPadding } from '../lib/safeArea'
import { useKeyboardOcclusion } from '../hooks/useKeyboardOcclusion'
import { sheetGeometry } from '../lib/sheetGeometry.cjs'

export default function MapSheet({ visible, onClose, title, children, footer, keyboardAware = false, dismissDisabled = false, confirmDiscard = false, maxSheetHeight = 760 }) {
  const insets = useSafeAreaInsets(); const { height } = useWindowDimensions()
  const { keyboardOpen } = useKeyboardOcclusion()
  const rootRef = useRef(null)
  const [rootFrame, setRootFrame] = useState(null)
  const [keyboardTop, setKeyboardTop] = useState(null)
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const offset = useRef(new Animated.Value(0)).current
  const closeRef = useRef(onClose); closeRef.current = onClose
  const disabledRef = useRef(dismissDisabled); disabledRef.current = dismissDisabled
  const closing = useRef(false)
  const measureRoot = useCallback(() => {
    rootRef.current?.measureInWindow?.((_x, y, _width, measuredHeight) => {
      if (measuredHeight > 0) setRootFrame(previous => previous?.y === y && previous?.height === measuredHeight ? previous : { y, height: measuredHeight })
    })
  }, [])
  const close = () => {
    if (closing.current || disabledRef.current) return
    closing.current = true
    // Finish when the slide-out reports back, or after a short timeout: on
    // Android a native animation in a re-shown Modal may never report back,
    // which used to leave `closing` stuck and Done/Back doing nothing.
    let finished = false
    const finish = () => { if (finished) return; finished = true; closing.current = false; closeRef.current() }
    Animated.timing(offset, { toValue: height, duration: 180, useNativeDriver: true }).start(finish)
    setTimeout(finish, 260)
  }
  const requestClose = () => {
    if (disabledRef.current || closing.current) return
    if (confirmDiscard) {
      Animated.spring(offset, { toValue: 0, useNativeDriver: true }).start()
      Keyboard.dismiss()
      setConfirmingDiscard(true)
    } else close()
  }
  const closeAction = useRef(requestClose); closeAction.current = requestClose
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => !disabledRef.current,
    onPanResponderMove: (_, gesture) => offset.setValue(Math.max(0, gesture.dy)),
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dy > 80 || (gesture.dy > 10 && gesture.vy > 0.8)) closeAction.current()
      else Animated.spring(offset, { toValue: 0, useNativeDriver: true }).start()
    },
    onPanResponderTerminate: () => Animated.spring(offset, { toValue: 0, useNativeDriver: true }).start(),
  })).current
  useEffect(() => { if (visible) { closing.current = false; setConfirmingDiscard(false); offset.setValue(0) } }, [visible, offset])
  useEffect(() => {
    if (!visible || !keyboardAware) { setKeyboardTop(null); return }
    let timer
    const show = event => {
      const top = event.endCoordinates?.screenY ?? Dimensions.get('screen').height - (event.endCoordinates?.height || 0)
      setKeyboardTop(top)
      clearTimeout(timer); timer = setTimeout(measureRoot, 80)
    }
    const hide = () => { clearTimeout(timer); setKeyboardTop(null); measureRoot() }
    const subscriptions = [Keyboard.addListener('keyboardDidShow', show), Keyboard.addListener('keyboardDidHide', hide)]
    if (Platform.OS === 'ios') subscriptions.push(Keyboard.addListener('keyboardWillChangeFrame', show))
    return () => { clearTimeout(timer); subscriptions.forEach(subscription => subscription.remove()) }
  }, [visible, keyboardAware, measureRoot])
  const { safeTop, overlap, sheetHeight } = sheetGeometry({ windowHeight: height, frame: rootFrame, insetTop: insets.top, keyboardTop, keyboardAware, maxSheetHeight })
  // Mount a fresh Modal on every open instead of hiding and re-showing one:
  // on Android a re-shown Modal reuses its old window, which lost the
  // nav-bar setting and made Done untappable from the second open on.
  if (!visible) return null
  return <Modal visible transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={() => confirmingDiscard ? setConfirmingDiscard(false) : requestClose()}>
    <View ref={rootRef} collapsable={false} onLayout={measureRoot} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#0005', paddingTop: safeTop, paddingBottom: overlap }}>
      <Pressable style={{ flex: 1 }} onPress={requestClose} accessibilityRole="button" accessibilityLabel={`Close ${title}`} />
      <Animated.View style={{ height: sheetHeight, maxHeight: '100%', backgroundColor: C.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, overflow: 'hidden', transform: [{ translateY: offset }] }}>
        <View {...pan.panHandlers} collapsable={false} style={{ height: 38, alignItems: 'center', justifyContent: 'center' }}><View pointerEvents="none" style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: C.line }} /></View>
        <View style={[ui.row, { paddingHorizontal: 16, paddingBottom: 12, gap: 12 }]}><TouchableOpacity onPress={requestClose} accessibilityLabel="Back" accessibilityRole="button" hitSlop={12}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><View {...pan.panHandlers} collapsable={false} style={{ flex: 1, minHeight: 32, justifyContent: 'center' }}><Text pointerEvents="none" style={ui.heading}>{title}</Text></View></View>
        {children}
        <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: keyboardAware && keyboardOpen ? 10 : footerBottomPadding(insets.bottom), borderTopWidth: 1, borderTopColor: C.line }}>{typeof footer === 'function' ? footer(requestClose) : footer}</View>
      </Animated.View>
      {confirmingDiscard && <View accessibilityViewIsModal style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: '#0008', justifyContent: 'center', paddingHorizontal: 24, paddingTop: insets.top, paddingBottom: insets.bottom }}><View style={[ui.card, { padding: 20, marginBottom: 0 }]}><Text accessibilityRole="header" style={ui.heading}>Discard changes?</Text><Text style={[ui.muted, { marginVertical: 12, lineHeight: 21 }]}>Your changes have not been saved.</Text><TouchableOpacity accessibilityRole="button" style={ui.button} onPress={() => setConfirmingDiscard(false)}><Text style={ui.buttonText}>Keep editing</Text></TouchableOpacity><TouchableOpacity accessibilityRole="button" style={[ui.outline, { marginTop: 8 }]} onPress={() => { setConfirmingDiscard(false); close() }}><Text style={{ color: C.text, fontWeight: '700' }}>Discard</Text></TouchableOpacity></View></View>}
    </View>
  </Modal>
}
