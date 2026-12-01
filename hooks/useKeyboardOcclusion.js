import { useEffect, useRef, useState } from 'react'
import { Dimensions, Keyboard, Platform } from 'react-native'

// Android may resize the app for the keyboard or leave it overlaid depending on the device.
export function useKeyboardOcclusion() {
  const containerRef = useRef(null)
  const [keyboardOpen, setKeyboardOpen] = useState(false)
  const [overlap, setOverlap] = useState(0)
  useEffect(() => {
    let timer
    const show = Keyboard.addListener('keyboardDidShow', event => {
      setKeyboardOpen(true)
      if (Platform.OS !== 'android') return
      const keyboardTop = event.endCoordinates?.screenY ?? (Dimensions.get('screen').height - (event.endCoordinates?.height || 0))
      clearTimeout(timer)
      timer = setTimeout(() => containerRef.current?.measureInWindow((_x, y, _width, height) => setOverlap(Math.max(0, Math.round(y + height - keyboardTop)))), 80)
    })
    const hide = Keyboard.addListener('keyboardDidHide', () => { clearTimeout(timer); setKeyboardOpen(false); setOverlap(0) })
    return () => { clearTimeout(timer); show.remove(); hide.remove() }
  }, [])
  return { containerRef, keyboardOpen, overlap }
}
