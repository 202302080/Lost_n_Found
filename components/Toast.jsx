import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Pressable, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

const ToastContext = createContext({ show: () => {}, toast: null, dismiss: () => {}, registerModal: () => () => {} })
export function useToast() { return useContext(ToastContext).show }
export function useToastModal(visible) {
  const { registerModal } = useContext(ToastContext)
  useEffect(() => visible ? registerModal() : undefined, [visible, registerModal])
}
export function ToastHost() {
  const { toast, dismiss } = useContext(ToastContext)
  const insets = useSafeAreaInsets()
  if (!toast) return null
  return <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 10, left: 16, right: 16, alignItems: 'center', zIndex: 100 }}><Pressable accessibilityRole="button" accessibilityLabel={`${toast.message}. Dismiss`} onPress={dismiss} style={{ width: '100%', maxWidth: 588, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: toast.type === 'error' ? '#9b3429' : '#205733', elevation: 5 }}><Ionicons name={toast.type === 'error' ? 'alert-circle-outline' : 'checkmark-circle-outline'} size={21} color="white" /><Text style={{ flex: 1, color: 'white', fontWeight: '600', lineHeight: 20 }}>{toast.message}</Text><Ionicons name="close" size={18} color="white" /></Pressable></View>
}
export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null)
  const [modalCount, setModalCount] = useState(0)
  const timer = useRef(null)
  const dismiss = useCallback(() => { clearTimeout(timer.current); setToast(null) }, [])
  const registerModal = useCallback(() => {
    setModalCount(count => count + 1)
    return () => setModalCount(count => Math.max(0, count - 1))
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  const show = useCallback((message, type = 'success') => {
    clearTimeout(timer.current)
    setToast({ message, type })
    AccessibilityInfo.announceForAccessibility(message)
    timer.current = setTimeout(() => setToast(null), type === 'error' ? 5000 : 3500)
  }, [])
  return <ToastContext.Provider value={{ show, toast, dismiss, registerModal }}><View style={{ flex: 1 }}>{children}{modalCount === 0 && <ToastHost />}</View></ToastContext.Provider>
}
