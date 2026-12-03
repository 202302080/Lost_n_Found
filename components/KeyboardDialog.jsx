import { KeyboardAwareScrollView, KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { ToastHost } from './Toast'

// Dialog content can scroll into view while the keyboard is open on either platform.
export default function KeyboardDialog({ active, children }) {
  return <KeyboardAvoidingView enabled={active} behavior="padding" automaticOffset style={{ flex: 1, backgroundColor: '#0008' }}>
    <KeyboardAwareScrollView enabled={active} bottomOffset={16} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }}>
      {children}
    </KeyboardAwareScrollView>
    <ToastHost />
  </KeyboardAvoidingView>
}
