import { useEffect, useRef } from 'react'
import { Animated, Modal, PanResponder, Pressable, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { C, ui } from './AppUI'
import { footerBottomPadding } from '../lib/safeArea'

export default function MapSheet({ visible, onClose, title, children, footer }) {
  const insets = useSafeAreaInsets(); const { height } = useWindowDimensions()
  const offset = useRef(new Animated.Value(0)).current
  const closeRef = useRef(onClose); closeRef.current = onClose
  const closing = useRef(false)
  const close = () => {
    if (closing.current) return
    closing.current = true
    Animated.timing(offset, { toValue: height, duration: 180, useNativeDriver: true }).start(() => { closing.current = false; closeRef.current() })
  }
  const closeAction = useRef(close); closeAction.current = close
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderMove: (_, gesture) => offset.setValue(Math.max(0, gesture.dy)),
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dy > 80 || (gesture.dy > 10 && gesture.vy > 0.8)) closeAction.current()
      else Animated.spring(offset, { toValue: 0, useNativeDriver: true }).start()
    },
    onPanResponderTerminate: () => Animated.spring(offset, { toValue: 0, useNativeDriver: true }).start(),
  })).current
  useEffect(() => { if (visible) { closing.current = false; offset.setValue(0) } }, [visible, offset])
  return <Modal visible={visible} transparent statusBarTranslucent animationType="slide" onRequestClose={close}>
    <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#0005' }}>
      <Pressable style={{ flex: 1 }} onPress={close} accessibilityRole="button" accessibilityLabel={`Close ${title}`} />
      <Animated.View style={{ height: Math.min(height * 0.78, 760), backgroundColor: C.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, overflow: 'hidden', transform: [{ translateY: offset }] }}>
        <View {...pan.panHandlers} collapsable={false} style={{ height: 38, alignItems: 'center', justifyContent: 'center' }}><View pointerEvents="none" style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: C.line }} /></View>
        <View style={[ui.row, { paddingHorizontal: 16, paddingBottom: 12, gap: 12 }]}><TouchableOpacity onPress={close} accessibilityLabel="Back" accessibilityRole="button" hitSlop={10}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><View {...pan.panHandlers} collapsable={false} style={{ flex: 1, minHeight: 32, justifyContent: 'center' }}><Text pointerEvents="none" style={ui.heading}>{title}</Text></View></View>
        {children}
        <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: footerBottomPadding(insets.bottom), borderTopWidth: 1, borderTopColor: C.line }}>{footer}</View>
      </Animated.View>
    </View>
  </Modal>
}
