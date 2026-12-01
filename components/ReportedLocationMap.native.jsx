import { useState } from 'react'
import { Text, TouchableOpacity, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { C, ui } from './AppUI'
import { previewMapHtml } from '../lib/mapControls'
export default function ReportedLocationMap({ latitude, longitude }) {
  const [failed, setFailed] = useState(false); const [version, setVersion] = useState(0)
  if (failed) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 }}><Text style={[ui.muted, { textAlign: 'center' }]}>The map could not load. Check your connection and try again.</Text><TouchableOpacity style={[ui.outline, { marginTop: 12 }]} onPress={() => { setFailed(false); setVersion(v => v + 1) }}><Text style={{ color: C.green, fontWeight: '700' }}>Retry map</Text></TouchableOpacity></View>
  return <WebView key={version} style={{ flex: 1 }} originWhitelist={['*']} source={{ html: previewMapHtml(Number(latitude), Number(longitude), true, true) }} applicationNameForUserAgent="FoundIT/1.0" onError={() => setFailed(true)} />
}
