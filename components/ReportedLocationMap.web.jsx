import { View } from 'react-native'
import { previewMapHtml } from '../lib/mapControls'
export default function ReportedLocationMap({ latitude, longitude }) {
  return <View style={{ flex: 1 }}><iframe title="Reported location on OpenStreetMap" srcDoc={previewMapHtml(Number(latitude), Number(longitude), true, true)} style={{ width: '100%', height: '100%', border: 0 }} /></View>
}
