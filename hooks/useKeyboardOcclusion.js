import { useCallback, useEffect, useRef, useState } from 'react'
import { Dimensions, Keyboard, Platform } from 'react-native'

// Measure the actual covered part: Android can either resize or overlay the app.
export function useKeyboardOcclusion() {
  const containerRef = useRef(null)
  const keyboardTopRef = useRef(null)
  const [keyboardOpen, setKeyboardOpen] = useState(false)
  const [overlap, setOverlap] = useState(0)
  const measureOverlap = useCallback(() => {
    if (Platform.OS !== 'android' || keyboardTopRef.current == null) return
    containerRef.current?.measureInWindow((_x, y, _width, height) => {
      if (keyboardTopRef.current != null) setOverlap(Math.max(0, Math.round(y + height - keyboardTopRef.current)))
    })
  }, [])
  useEffect(() => {
    let timer; let settledTimer
    const show = Keyboard.addListener('keyboardDidShow', event => {
      setKeyboardOpen(true)
      if (Platform.OS !== 'android') return
      keyboardTopRef.current = event.endCoordinates?.screenY ?? (Dimensions.get('screen').height - (event.endCoordinates?.height || 0))
      clearTimeout(timer); clearTimeout(settledTimer)
      timer = setTimeout(measureOverlap, 80)
      settledTimer = setTimeout(measureOverlap, 300)
    })
    const hide = Keyboard.addListener('keyboardDidHide', () => { clearTimeout(timer); clearTimeout(settledTimer); keyboardTopRef.current = null; setKeyboardOpen(false); setOverlap(0) })
    return () => { clearTimeout(timer); clearTimeout(settledTimer); show.remove(); hide.remove() }
  }, [measureOverlap])
  return { containerRef, keyboardOpen, overlap, measureOverlap }
}
