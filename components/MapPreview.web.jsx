import { View } from 'react-native'
import { previewMapHtml } from '../lib/mapControls'
export default function MapPreview({ latitude, longitude, style }) {
  return <View style={[{ height: 170, overflow: 'hidden', borderRadius: 12, marginTop: 16 }, style]}><iframe title="Reported location on OpenStreetMap" srcDoc={previewMapHtml(Number(latitude), Number(longitude))} style={{ width: '100%', height: '100%', border: 0 }} /></View>
}
