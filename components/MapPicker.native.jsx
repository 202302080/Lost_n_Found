import { useEffect, useMemo, useState } from 'react'
import { Text, TouchableOpacity, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { C, ui } from './AppUI'
import { isInsideCampus } from '../lib/campusBoundary'
import { campusPickerHtml } from '../lib/mapControls'
import { formatCoordinates, useCampusPlace } from '../lib/campusPlace'
import MapSheet from './MapSheet'

export default function MapPicker({ visible, onClose, value, onSelect, readOnly = false }) {
  const [point, setPoint] = useState(value); const [error, setError] = useState(''); const [mapFailed, setMapFailed] = useState(false); const [mapVersion, setMapVersion] = useState(0)
  useEffect(() => { if (visible) { setPoint(value); setError(''); setMapFailed(false) } }, [visible, value?.latitude, value?.longitude])
  const html = useMemo(() => campusPickerHtml({ value, readOnly }), [value?.latitude, value?.longitude, readOnly])
  const place = useCampusPlace(point)
  const ready = !!point && isInsideCampus(point.latitude, point.longitude)
  const footer = <>
    {ready ? <View style={{ marginBottom: 10 }} accessibilityLiveRegion="polite">
      <Text style={{ color: C.text, fontWeight: '700' }}>{place.loading ? 'Finding the place…' : place.name || 'Pinned location'}</Text>
      <Text style={[ui.muted, { fontSize: 12, marginTop: 2 }]}>{formatCoordinates(point)}</Text>
    </View> : <Text style={[ui.muted, { marginBottom: 8, lineHeight: 19 }]}>Tap where the item was, inside the outlined CvSU Indang campus. The location name is set from your pin.</Text>}
    {!!(error || place.error) && <Text style={ui.error} accessibilityLiveRegion="polite">{error || place.error}</Text>}
    <TouchableOpacity accessibilityRole="button" disabled={!ready} accessibilityState={{ disabled: !ready }} style={[ui.button, { opacity: ready ? 1 : 0.5 }]} onPress={() => { onSelect(point); onClose() }}><Text style={ui.buttonText}>Use this location</Text></TouchableOpacity>
  </>
  return <MapSheet visible={visible} onClose={onClose} title="Pin the location" footer={footer}>
      {mapFailed ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}><Text style={[ui.muted, { textAlign: 'center', lineHeight: 21 }]}>The map could not load. Check your connection and try again. A pin is required to post.</Text><TouchableOpacity style={[ui.outline, { marginTop: 16 }]} onPress={() => { setMapFailed(false); setError(''); setMapVersion(v => v + 1) }}><Text style={{ color: C.green, fontWeight: '700' }}>Retry map</Text></TouchableOpacity></View> : <WebView key={mapVersion} originWhitelist={['*']} source={{ html }} applicationNameForUserAgent="FoundIT/1.0" onError={() => setMapFailed(true)} onHttpError={() => setMapFailed(true)} onMessage={event => { try { const p = JSON.parse(event.nativeEvent.data); if (p.mapError) setMapFailed(true); else if (p.outside || !isInsideCampus(p.latitude, p.longitude)) setError('Choose a point inside the campus outline.'); else { setPoint({ latitude: p.latitude, longitude: p.longitude }); setError('') } } catch { setError('Could not select that location. Please try again.') } }} />}
  </MapSheet>
}
