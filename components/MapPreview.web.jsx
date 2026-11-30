import { View } from 'react-native'
export default function MapPreview({ latitude, longitude }) {
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${longitude - 0.004}%2C${latitude - 0.003}%2C${longitude + 0.004}%2C${latitude + 0.003}&layer=mapnik&marker=${latitude}%2C${longitude}`
  return <View style={{ height: 150, overflow: 'hidden', borderRadius: 12, marginTop: 16 }}><iframe title="Reported location on OpenStreetMap" src={src} style={{ width: '100%', height: '100%', border: 0 }} /></View>
}
