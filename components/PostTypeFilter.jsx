import { useEffect, useRef, useState } from 'react'
import { Animated, Easing, I18nManager, Pressable, Text, View } from 'react-native'
import { C } from './AppUI'
import { useReduceMotion } from './MotionUI'

const OPTIONS = [['all', 'All'], ['lost', 'Lost'], ['found', 'Found']]

export default function PostTypeFilter({ value, onChange, style }) {
  const selectedIndex = Math.max(0, OPTIONS.findIndex(([option]) => option === value))
  const position = useRef(new Animated.Value(selectedIndex)).current
  const reducedMotion = useReduceMotion()
  const [width, setWidth] = useState(0)
  const segmentWidth = Math.max(0, (width - 8) / OPTIONS.length)

  useEffect(() => {
    if (reducedMotion) { position.setValue(selectedIndex); return }
    const animation = Animated.timing(position, { toValue: selectedIndex, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: true })
    animation.start()
    return () => animation.stop()
  }, [position, selectedIndex, reducedMotion])

  const translateX = position.interpolate({ inputRange: [0, 1, 2], outputRange: I18nManager.isRTL ? [segmentWidth * 2, segmentWidth, 0] : [0, segmentWidth, segmentWidth * 2] })
  return <View accessibilityRole="radiogroup" accessibilityLabel="Filter by post type" onLayout={event => setWidth(event.nativeEvent.layout.width)} style={[{ flexDirection: 'row', overflow: 'hidden', borderRadius: 28, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, padding: 3 }, style]}>
    {width > 0 && <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 3, top: 3, bottom: 3, width: segmentWidth, borderRadius: 24, backgroundColor: C.green, transform: [{ translateX }] }} />}
    {OPTIONS.map(([option, label]) => {
      const selected = value === option
      return <Pressable key={option} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: selected }} onPress={() => onChange(option)} style={{ flex: 1, minWidth: 0, minHeight: 42, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: selected ? 'white' : C.text, fontSize: 14, fontWeight: selected ? '700' : '600', textAlign: 'center', flexShrink: 1 }}>{label}</Text>
      </Pressable>
    })}
  </View>
}
