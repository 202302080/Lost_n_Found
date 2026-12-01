import { useState } from 'react'
import { Modal, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { C, ui } from './AppUI'
import { isInsideCampus } from '../lib/campusBoundary'

export default function MapPicker({ visible, onClose, value, onSelect, readOnly = false, locationLabel }) {
  const [lat, setLat] = useState(value?.latitude?.toString() || '')
  const [lon, setLon] = useState(value?.longitude?.toString() || '')
  const latitude = Number(lat), longitude = Number(lon)
  const valid = !!lat.trim() && !!lon.trim() && isInsideCampus(latitude, longitude)
  const centerLat = value?.latitude ?? 14.2005, centerLon = value?.longitude ?? 120.882
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${centerLon - 0.008}%2C${centerLat - 0.008}%2C${centerLon + 0.008}%2C${centerLat + 0.008}&layer=mapnik${valid ? `&marker=${latitude}%2C${longitude}` : ''}`
  return <Modal visible={visible} animationType="slide" onRequestClose={onClose}><View style={{ flex: 1, backgroundColor: C.bg }}>
    <View style={[ui.row, { paddingHorizontal: 16, paddingVertical: 14, gap: 14 }]}><TouchableOpacity onPress={onClose} accessibilityLabel="Back" accessibilityRole="button" hitSlop={10}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text style={ui.heading}>{readOnly ? 'Reported location' : 'Choose location'}</Text></View>
    <iframe title="OpenStreetMap location" src={src} style={{ flex: 1, width: '100%', border: 0 }} />
    <View style={{ padding: 16, borderTopWidth: 1, borderTopColor: C.line }}><Text style={[ui.muted, { marginBottom: 8 }]}>OpenStreetMap contributors</Text>{readOnly ? <><View style={{ backgroundColor: C.sage, borderRadius: 10, padding: 12 }}><Text style={{ color: C.text }}>The reported location may be approximate.</Text></View><Text style={[ui.muted, { marginTop: 12 }]}>Reported location</Text><Text style={{ color: C.text, fontWeight: '700', marginTop: 4, marginBottom: 12 }}>{locationLabel || 'Pinned location'}</Text><TouchableOpacity style={ui.button} onPress={onClose} accessibilityRole="button"><Text style={ui.buttonText}>Done</Text></TouchableOpacity></> : <><Text style={[ui.muted, { marginBottom: 8 }]}>Enter coordinates within CvSU Indang campus. Map pin is optional.</Text><TextInput style={[ui.input, { marginBottom: 8 }]} placeholder="Latitude" value={lat} onChangeText={setLat} keyboardType="decimal-pad" /><TextInput style={ui.input} placeholder="Longitude" value={lon} onChangeText={setLon} keyboardType="decimal-pad" />{!!lat && !!lon && !valid && <Text style={ui.error}>Choose a point inside the campus outline.</Text>}<TouchableOpacity accessibilityRole="button" style={[ui.button, { marginTop: 10, opacity: valid ? 1 : 0.5 }]} disabled={!valid} onPress={() => { onSelect({ latitude, longitude }); onClose() }}><Text style={ui.buttonText}>Use this location</Text></TouchableOpacity>{value && <TouchableOpacity accessibilityRole="button" onPress={() => { onSelect(null); onClose() }} style={{ alignItems: 'center', padding: 12 }}><Text style={{ color: C.green, fontWeight: '700' }}>Remove pin</Text></TouchableOpacity>}</>}</View>
  </View></Modal>
}
