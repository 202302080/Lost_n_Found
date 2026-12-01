import { Platform } from 'react-native'

// Leave a visible gap beyond the system navigation inset, including on
// Android devices that report a zero bottom inset in edge-to-edge mode.
export function footerBottomPadding(bottomInset, gap = 12) {
  return Math.max(bottomInset || 0, Platform.OS === 'android' ? 24 : 0) + gap
}
