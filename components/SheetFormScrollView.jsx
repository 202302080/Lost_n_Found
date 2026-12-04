import { useCallback, useEffect, useRef } from 'react'
import { Keyboard, ScrollView, TextInput } from 'react-native'

// MapSheet already sizes itself above the keyboard. Scroll only within the
// remaining content viewport, rather than adding a second keyboard inset.
export default function SheetFormScrollView({ children, onLayout, onScroll, ...props }) {
  const scrollRef = useRef(null)
  const scrollY = useRef(0)
  const timers = useRef([])
  const revealFocused = useCallback(() => {
    const input = TextInput.State.currentlyFocusedInput()
    if (!input?.measureInWindow || !scrollRef.current?.measureInWindow) return
    scrollRef.current.measureInWindow((_x, top, _width, height) => {
      if (!height) return
      input.measureInWindow((_inputX, inputTop, _inputWidth, inputHeight) => {
        const upper = top + 8
        const lower = top + height - 8
        let delta = 0
        if (inputTop < upper || inputHeight > lower - upper) delta = inputTop - upper
        else if (inputTop + inputHeight > lower) delta = inputTop + inputHeight - lower
        if (Math.abs(delta) > 1) scrollRef.current?.scrollTo({ y: Math.max(0, scrollY.current + delta), animated: true })
      })
    })
  }, [])
  const scheduleReveal = useCallback(() => {
    timers.current.forEach(clearTimeout)
    timers.current = [setTimeout(revealFocused, 120), setTimeout(revealFocused, 350)]
  }, [revealFocused])
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidShow', scheduleReveal)
    return () => { subscription.remove(); timers.current.forEach(clearTimeout) }
  }, [scheduleReveal])

  return <ScrollView {...props} ref={scrollRef} style={[{ flex: 1 }, props.style]} onFocus={scheduleReveal} onLayout={event => { onLayout?.(event); scheduleReveal() }} onScroll={event => { scrollY.current = event.nativeEvent.contentOffset.y; onScroll?.(event) }} scrollEventThrottle={16}>{children}</ScrollView>
}
