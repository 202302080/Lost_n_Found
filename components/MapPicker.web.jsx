import { useEffect, useState } from 'react'
import { Text, TextInput, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { C, ui } from './AppUI'
import { isInsideCampus } from '../lib/campusBoundary'
import { previewMapHtml } from '../lib/mapControls'
import MapSheet from './MapSheet'

export default function MapPicker({ visible, onClose, value, onSelect, readOnly = false, locationLabel }) {
  const [lat, setLat] = useState(value?.latitude?.toString() || '')
  const [lon, setLon] = useState(value?.longitude?.toString() || '')
  useEffect(() => { if (visible) { setLat(value?.latitude?.toString() || ''); setLon(value?.longitude?.toString() || '') } }, [visible, value?.latitude, value?.longitude])
  const latitude = Number(lat), longitude = Number(lon)
  const valid = !!lat.trim() && !!lon.trim() && isInsideCampus(latitude, longitude)
  const centerLat = value?.latitude ?? 14.2005, centerLon = value?.longitude ?? 120.882
  const src = previewMapHtml(valid ? latitude : centerLat, valid ? longitude : centerLon, valid || !!value, true)
  const footer = <><Text style={[ui.muted, { marginBottom: 8 }]}>Enter coordinates within CvSU Indang campus. Map pin is optional.</Text><TextInput style={[ui.input, { marginBottom: 8 }]} placeholder="Latitude" value={lat} onChangeText={setLat} keyboardType="decimal-pad" /><TextInput style={ui.input} placeholder="Longitude" value={lon} onChangeText={setLon} keyboardType="decimal-pad" />{!!lat && !!lon && !valid && <Text style={ui.error}>Choose a point inside the campus outline.</Text>}<TouchableOpacity accessibilityRole="button" style={[ui.button, { marginTop: 10, opacity: valid ? 1 : 0.5 }]} disabled={!valid} onPress={() => { onSelect({ latitude, longitude }); onClose() }}><Text style={ui.buttonText}>Use this location</Text></TouchableOpacity>{value && <TouchableOpacity accessibilityRole="button" onPress={() => { onSelect(null); onClose() }} style={{ alignItems: 'center', padding: 10 }}><Text style={{ color: C.green, fontWeight: '700' }}>Remove pin</Text></TouchableOpacity>}</>
  return <MapSheet visible={visible} onClose={onClose} title="Choose location" footer={footer}><View style={{ flex: 1 }}><iframe title="OpenStreetMap location" srcDoc={src} style={{ width: '100%', height: '100%', border: 0 }} /></View></MapSheet>
}
