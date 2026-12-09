import { Text, View } from 'react-native'
import { passwordRequirements } from '../lib/password-validation'

const shortLabels = { length: '8 characters', lowercase: 'lowercase', uppercase: 'uppercase', number: 'number', symbol: 'symbol' }
const spaceForLongestHint = 'Needs: 8 characters, lowercase, uppercase, number, symbol'

export default function PasswordChecklist({ password }) {
  if (!password) return null
  const missing = passwordRequirements(password).filter(item => !item.met).map(item => shortLabels[item.id])
  const hint = missing.length ? `Needs: ${missing.join(', ')}` : 'All password requirements met'
  const textStyle = { color: missing.length ? '#a32c22' : '#205733', fontSize: 13, lineHeight: 19 }
  return <View style={{ marginTop: 2, marginBottom: 10 }}>
    <Text accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[textStyle, { opacity: 0 }]}>{spaceForLongestHint}</Text>
    <Text style={[textStyle, { position: 'absolute', top: 0, left: 0, right: 0 }]}>{hint}</Text>
  </View>
}
