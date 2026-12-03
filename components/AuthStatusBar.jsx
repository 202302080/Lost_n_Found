import { Image, View } from 'react-native'

// Keep the hero artwork behind the system icons while scrolling content stays below them.
export default function AuthStatusBar({ art, layout, inset, split }) {
  if (!inset) return null
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: inset, overflow: 'hidden', backgroundColor: '#fff9f1' }}>
    <View style={{ width: layout.columnWidth, height: inset, overflow: 'hidden', alignSelf: split ? 'flex-start' : 'center', backgroundColor: '#205a23' }}>
      <Image source={art.source} resizeMode="cover" accessible={false} style={[{ position: 'absolute' }, layout.image]} />
    </View>
  </View>
}
