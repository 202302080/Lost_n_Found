import { View } from 'react-native'
import { WebView } from 'react-native-webview'
import { previewMapHtml } from '../lib/mapControls'
export default function MapPreview({ latitude, longitude, style }) {
  return <View style={[{ height: 170, overflow: 'hidden', borderRadius: 12, marginTop: 16 }, style]}><WebView originWhitelist={['*']} source={{ html: previewMapHtml(Number(latitude), Number(longitude)) }} applicationNameForUserAgent="FoundIT/1.0" scrollEnabled={false} /></View>
}
