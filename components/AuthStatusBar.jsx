import { Image, View } from 'react-native'

// Continue the hero artwork through the system inset without placing controls there.
export default function AuthStatusBar({ source, inset, width, imageHeight }) {
  if (!inset) return null
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: inset, overflow: 'hidden', backgroundColor: '#205a23', alignItems: 'center' }}>
    <Image source={source} resizeMode="cover" accessible={false} style={{ position: 'absolute', top: inset - Math.round(imageHeight * 0.08), width: Math.min(width, 600), height: imageHeight }} />
  </View>
}
