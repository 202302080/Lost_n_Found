import { Image } from 'react-native'

export default function Wordmark({ size = 52 }) {
  return <Image source={require('../assets/img/foundit-wordmark.png')} resizeMode="contain" style={{ width: size * 5.2, height: size * 1.75 }} accessibilityRole="image" accessibilityLabel="Found IT!" />
}
