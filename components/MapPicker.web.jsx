import { useEffect, useMemo, useRef, useState } from 'react'
import { Text, TouchableOpacity, View } from 'react-native'
import { C, ui } from './AppUI'
import { isInsideCampus } from '../lib/campusBoundary'
import { campusPickerHtml } from '../lib/mapControls'
import { formatCoordinates, useCampusPlace } from '../lib/campusPlace'
import MapSheet from './MapSheet'

// The same tappable campus map as on devices, posting taps from its frame.
export default function MapPicker({ visible, onClose, value, onSelect, readOnly = false }) {
  const [point, setPoint] = useState(value); const [error, setError] = useState(''); const [mapFailed, setMapFailed] = useState(false); const [mapVersion, setMapVersion] = useState(0)
  const frame = useRef(null)
  useEffect(() => { if (visible) { setPoint(value); setError(''); setMapFailed(false) } }, [visible, value?.latitude, value?.longitude])
  const html = useMemo(() => campusPickerHtml({ value, readOnly, send: "(function(message){window.parent.postMessage(message,'*')})" }), [value?.latitude, value?.longitude, readOnly])
  useEffect(() => {
    if (!visible) return
    const receive = event => {
      if (!frame.current || event.source !== frame.current.contentWindow || typeof event.data !== 'string') return
      try {
        const p = JSON.parse(event.data)
        if (p.mapError) setMapFailed(true)
        else if (p.outside || !isInsideCampus(p.latitude, p.longitude)) setError('Choose a point inside the campus outline.')
        else { setPoint({ latitude: p.latitude, longitude: p.longitude }); setError('') }
      } catch { setError('Could not select that location. Please try again.') }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [visible])
  const place = useCampusPlace(point)
  const ready = !!point && isInsideCampus(point.latitude, point.longitude)
  const footer = <>
    {ready ? <View style={{ marginBottom: 10 }} accessibilityLiveRegion="polite">
      <Text style={{ color: C.text, fontWeight: '700' }}>{place.loading ? 'Finding the place…' : place.name || 'Pinned location'}</Text>
      <Text style={[ui.muted, { fontSize: 12, marginTop: 2 }]}>{formatCoordinates(point)}</Text>
    </View> : <Text style={[ui.muted, { marginBottom: 8, lineHeight: 19 }]}>Click where the item was, inside the outlined CvSU Indang campus. The location name is set from your pin.</Text>}
    {!!(error || place.error) && <Text style={ui.error} accessibilityLiveRegion="polite">{error || place.error}</Text>}
    <TouchableOpacity accessibilityRole="button" disabled={!ready} accessibilityState={{ disabled: !ready }} style={[ui.button, { opacity: ready ? 1 : 0.5 }]} onPress={() => { onSelect(point); onClose() }}><Text style={ui.buttonText}>Use this location</Text></TouchableOpacity>
  </>
  return <MapSheet visible={visible} onClose={onClose} title="Pin the location" footer={footer}>
    {mapFailed ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}><Text style={[ui.muted, { textAlign: 'center', lineHeight: 21 }]}>The map could not load. Check your connection and try again. A pin is required to post.</Text><TouchableOpacity style={[ui.outline, { marginTop: 16 }]} onPress={() => { setMapFailed(false); setError(''); setMapVersion(v => v + 1) }}><Text style={{ color: C.green, fontWeight: '700' }}>Retry map</Text></TouchableOpacity></View>
      : <View style={{ flex: 1 }}><iframe key={mapVersion} ref={frame} title="Campus map: click to pin the location" srcDoc={html} style={{ width: '100%', height: '100%', border: 0 }} /></View>}
  </MapSheet>
}
