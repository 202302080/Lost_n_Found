import { Text, TouchableOpacity } from 'react-native'
import { C, ui } from './AppUI'
import MapSheet from './MapSheet'
import ReportedLocationMap from './ReportedLocationMap'
export default function ReportedLocationSheet({ visible, onClose, value, locationLabel }) {
  return <MapSheet visible={visible} onClose={onClose} title="Reported location" footer={close => <><Text style={[ui.muted, { fontSize: 13 }]}>Location may be approximate</Text><Text style={{ color: C.text, fontWeight: '700', marginTop: 4, marginBottom: 12 }} numberOfLines={2}>{locationLabel || 'Pinned location'}</Text><TouchableOpacity style={ui.button} onPress={close} accessibilityRole="button" hitSlop={6}><Text style={ui.buttonText}>Done</Text></TouchableOpacity></>}>
    {visible && value && <ReportedLocationMap latitude={value.latitude} longitude={value.longitude} />}
  </MapSheet>
}
