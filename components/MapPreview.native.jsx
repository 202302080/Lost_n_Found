import { View } from 'react-native'
import { WebView } from 'react-native-webview'
export default function MapPreview({ latitude, longitude }) {
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${longitude - 0.004}%2C${latitude - 0.003}%2C${longitude + 0.004}%2C${latitude + 0.003}&layer=mapnik&marker=${latitude}%2C${longitude}`
  return <View style={{ height: 150, overflow: 'hidden', borderRadius: 12, marginTop: 16 }}><WebView source={{ uri: src }} applicationNameForUserAgent="FoundIT/1.0" scrollEnabled={false} /></View>
}
