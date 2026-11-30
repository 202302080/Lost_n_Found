import { useState } from 'react'
import { Modal, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { C, ui } from './AppUI'
import { isInsideCampus } from '../lib/campusBoundary'

export default function MapPicker({ visible, onClose, value, onSelect, readOnly = false }) {
  const [lat, setLat] = useState(value?.latitude?.toString() || '')
  const [lon, setLon] = useState(value?.longitude?.toString() || '')
  const latitude = Number(lat), longitude = Number(lon)
  const valid = !!lat.trim() && !!lon.trim() && isInsideCampus(latitude, longitude)
  const centerLat = value?.latitude ?? 14.2005, centerLon = value?.longitude ?? 120.882
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${centerLon - 0.008}%2C${centerLat - 0.008}%2C${centerLon + 0.008}%2C${centerLat + 0.008}&layer=mapnik${valid ? `&marker=${latitude}%2C${longitude}` : ''}`
  return <Modal visible={visible} animationType="slide" onRequestClose={onClose}><View style={{ flex: 1, padding: 20, backgroundColor: C.bg }}><View style={[ui.row, { justifyContent: 'space-between' }]}><TouchableOpacity onPress={onClose} accessibilityLabel="Back" accessibilityRole="button"><Ionicons name="arrow-back" size={24} color={C.text} /></TouchableOpacity><Text style={ui.heading}>{readOnly ? 'Reported location' : 'Choose location'}</Text><View style={{ width: 24 }} /></View><iframe title="OpenStreetMap location" src={src} style={{ flex: 1, width: '100%', border: 0, marginTop: 12 }} /><Text style={[ui.muted, { marginVertical: 8 }]}>OpenStreetMap contributors</Text>{!readOnly && <><Text style={ui.muted}>Enter coordinates within CvSU Indang campus.</Text><TextInput style={ui.input} placeholder="Latitude" value={lat} onChangeText={setLat} /><TextInput style={ui.input} placeholder="Longitude" value={lon} onChangeText={setLon} />{!!lat && !!lon && !valid && <Text style={ui.error}>Choose a point inside the campus outline.</Text>}<TouchableOpacity style={[ui.button, { opacity: valid ? 1 : 0.5 }]} disabled={!valid} onPress={() => { onSelect({ latitude, longitude }); onClose() }}><Text style={ui.buttonText}>Use this location</Text></TouchableOpacity></>}</View></Modal>
}
