import { useState } from 'react'
import { Modal, Text, TouchableOpacity, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { C, ui } from './AppUI'
import { CAMPUS_BOUNDARY, isInsideCampus } from '../lib/campusBoundary'

export default function MapPicker({ visible, onClose, value, onSelect, readOnly = false, locationLabel }) {
  const insets = useSafeAreaInsets(); const [point, setPoint] = useState(value); const [error, setError] = useState(''); const [mapFailed, setMapFailed] = useState(false); const [mapVersion, setMapVersion] = useState(0)
  const lat = Number.isFinite(value?.latitude) ? value.latitude : 14.2005
  const lon = Number.isFinite(value?.longitude) ? value.longitude : 120.882
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1"><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"><style>html,body,#map{height:100%;margin:0}</style></head><body><div id="map"></div><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" onerror="window.ReactNativeWebView.postMessage(JSON.stringify({mapError:true}))"></script><script>
  if (typeof L === 'undefined') { window.ReactNativeWebView.postMessage(JSON.stringify({mapError:true})); } else {
  var boundary=${JSON.stringify(CAMPUS_BOUNDARY)}; var m=L.map('map').setView([${lat},${lon}],${value ? 17 : 15});
  var tileErrors=0; L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).on('tileload',function(){tileErrors=0;}).on('tileerror',function(){if(++tileErrors===4)window.ReactNativeWebView.postMessage(JSON.stringify({mapError:true}));}).addTo(m);
  var campus=L.polygon(boundary,{color:'#205733',weight:2,fillOpacity:0.08}).addTo(m);
  ${readOnly ? '' : "m.fitBounds(campus.getBounds(),{padding:[20,20]});m.setMaxBounds(campus.getBounds().pad(0.3));"}
  var marker=${value ? `L.marker([${lat},${lon}]).addTo(m)` : 'null'};
  function contains(lat,lon){var hit=false;for(var i=0,j=boundary.length-1;i<boundary.length;j=i++){var y1=boundary[j][0],x1=boundary[j][1],y2=boundary[i][0],x2=boundary[i][1];var cross=(lon-x1)*(y2-y1)-(lat-y1)*(x2-x1);if(Math.abs(cross)<1e-12&&lon>=Math.min(x1,x2)-1e-10&&lon<=Math.max(x1,x2)+1e-10&&lat>=Math.min(y1,y2)-1e-10&&lat<=Math.max(y1,y2)+1e-10)return true;if((y1>lat)!=(y2>lat)&&lon<(x2-x1)*(lat-y1)/(y2-y1)+x1)hit=!hit;}return hit;}
  ${readOnly ? '' : "m.on('click',function(e){if(!contains(e.latlng.lat,e.latlng.lng)){window.ReactNativeWebView.postMessage(JSON.stringify({outside:true}));return;}if(marker)marker.remove();marker=L.marker(e.latlng).addTo(m);window.ReactNativeWebView.postMessage(JSON.stringify({latitude:e.latlng.lat,longitude:e.latlng.lng}));});"}
  }
  </script></body></html>`
  return <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
    <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top }}>
      <View style={[ui.row, { paddingHorizontal: 16, paddingVertical: 14, gap: 14 }]}><TouchableOpacity onPress={onClose} accessibilityLabel="Back" accessibilityRole="button" hitSlop={10}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text style={ui.heading}>{readOnly ? 'Reported location' : 'Choose location'}</Text></View>
      {mapFailed ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}><Text style={[ui.muted, { textAlign: 'center', lineHeight: 21 }]}>{readOnly ? 'The map could not load. Check your connection and try again.' : 'The map could not load. Check your connection and try again. A map pin is optional.'}</Text><TouchableOpacity style={[ui.outline, { marginTop: 16 }]} onPress={() => { setMapFailed(false); setError(''); setMapVersion(v => v + 1) }}><Text style={{ color: C.green, fontWeight: '700' }}>Retry map</Text></TouchableOpacity></View> : <WebView key={mapVersion} originWhitelist={['*']} source={{ html }} applicationNameForUserAgent="FoundIT/1.0" onError={() => setMapFailed(true)} onHttpError={() => setMapFailed(true)} onMessage={event => { try { const p = JSON.parse(event.nativeEvent.data); if (p.mapError) setMapFailed(true); else if (p.outside || !isInsideCampus(p.latitude, p.longitude)) setError('Choose a point inside the campus outline.'); else { setPoint(p); setError('') } } catch { setError('Could not select that location. Please try again.') } }} />}
      <View style={{ padding: 16, paddingBottom: Math.max(insets.bottom, 16), borderTopWidth: 1, borderTopColor: C.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: C.sage, borderRadius: 10, padding: 12 }}><Ionicons name="location-outline" size={20} color={C.green} /><Text style={{ color: C.text, flex: 1, lineHeight: 20 }}>{readOnly ? 'The reported location may be approximate.' : 'Tap a point inside the outlined CvSU Indang campus.'}</Text></View>
        {readOnly && <><Text style={[ui.muted, { marginTop: 12 }]}>Reported location</Text><Text style={{ color: C.text, fontWeight: '700', marginTop: 4, marginBottom: 12 }}>{locationLabel || 'Pinned location'}</Text><TouchableOpacity style={ui.button} onPress={onClose} accessibilityRole="button"><Text style={ui.buttonText}>Done</Text></TouchableOpacity></>}
        {!!error && <Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>}
        {!readOnly && <><Text style={[ui.muted, { marginTop: 12, marginBottom: 10 }]}>{point ? 'Pin selected' : 'No pin selected'}</Text><TouchableOpacity accessibilityRole="button" disabled={!point || !isInsideCampus(point.latitude, point.longitude)} style={[ui.button, { opacity: point && isInsideCampus(point.latitude, point.longitude) ? 1 : 0.5 }]} onPress={() => { onSelect(point); onClose() }}><Text style={ui.buttonText}>Use this location</Text></TouchableOpacity>{point && <TouchableOpacity accessibilityRole="button" onPress={() => { onSelect(null); onClose() }} style={{ alignItems: 'center', padding: 12 }}><Text style={{ color: C.green, fontWeight: '700' }}>Remove pin</Text></TouchableOpacity>}</>}
      </View>
    </View>
  </Modal>
}
