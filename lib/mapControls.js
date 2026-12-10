import { CAMPUS_BOUNDARY } from './campusBoundary'
// Shared Leaflet controls use mobile-sized targets and keep the map attribution visible.
export const MAP_CONTROL_CSS = `
  .leaflet-control-zoom a, .foundit-recenter {
    width:44px !important; height:44px !important; line-height:44px !important;
    display:flex !important; align-items:center; justify-content:center;
    background:#fff; color:#205733 !important; text-decoration:none;
    font: 600 25px/1 Arial,sans-serif !important;
  }
  .leaflet-bar a.foundit-recenter { font-size:22px !important; border-top:1px solid #ccc; }
  .leaflet-touch .leaflet-bar { border:1px solid #c8cec8; box-shadow:0 2px 6px #0002; }
`

export const MAP_RECENTER_SCRIPT = `
  var zoomControl = m.zoomControl.getContainer();
  var zoomIn = zoomControl.querySelector('.leaflet-control-zoom-in');
  var zoomOut = zoomControl.querySelector('.leaflet-control-zoom-out');
  zoomIn.setAttribute('aria-label', 'Zoom in');
  zoomOut.setAttribute('aria-label', 'Zoom out');
  var recenter = L.DomUtil.create('a', 'foundit-recenter', zoomControl);
  recenter.href = '#'; recenter.title = 'Center on pin';
  recenter.setAttribute('role', 'button');
  recenter.setAttribute('aria-label', 'Center on pin');
  recenter.innerHTML = '&#9678;';
  L.DomEvent.disableClickPropagation(recenter);
  L.DomEvent.on(recenter, 'click', function(e) {
    L.DomEvent.preventDefault(e); L.DomEvent.stopPropagation(e);
    if (marker) m.setView(marker.getLatLng(), Math.max(m.getZoom(), 16), {animate:true});
    else if (typeof campus !== 'undefined') m.fitBounds(campus.getBounds(), {padding:[20,20], animate:true});
    else if (typeof fallbackCenter !== 'undefined') m.setView(fallbackCenter, 16, {animate:true});
  });
`

export function previewMapHtml(latitude, longitude, showMarker = true, interactive = false) {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"><style>html,body,#map{height:100%;margin:0}${MAP_CONTROL_CSS}</style></head><body><div id="map"></div><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script><script>
    var fallbackCenter=[${latitude},${longitude}]; var m=L.map('map',{zoomControl:${interactive},dragging:${interactive},touchZoom:${interactive},scrollWheelZoom:${interactive},doubleClickZoom:${interactive},boxZoom:${interactive},keyboard:${interactive},tap:${interactive}}).setView(fallbackCenter,16);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(m);
    var marker=${showMarker ? 'L.marker(fallbackCenter).addTo(m)' : 'null'};
    ${interactive ? MAP_RECENTER_SCRIPT : ''}
  </script></body></html>`
}

// Campus pin picker page. `send` names the function that posts a JSON string to the app:
// the React Native WebView bridge on devices, the parent window on the web.
export function campusPickerHtml({ value = null, readOnly = false, send = 'window.ReactNativeWebView.postMessage' } = {}) {
  const lat = Number.isFinite(value?.latitude) ? value.latitude : 14.2005
  const lon = Number.isFinite(value?.longitude) ? value.longitude : 120.882
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1"><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"><style>html,body,#map{height:100%;margin:0}${MAP_CONTROL_CSS}</style></head><body><div id="map"></div><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" onerror="${send}(JSON.stringify({mapError:true}))"></script><script>
  if (typeof L === 'undefined') { ${send}(JSON.stringify({mapError:true})); } else {
  var boundary=${JSON.stringify(CAMPUS_BOUNDARY)}; var m=L.map('map').setView([${lat},${lon}],${value ? 17 : 15});
  var tileErrors=0; L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).on('tileload',function(){tileErrors=0;}).on('tileerror',function(){if(++tileErrors===4)${send}(JSON.stringify({mapError:true}));}).addTo(m);
  var campus=L.polygon(boundary,{color:'#205733',weight:2,fillOpacity:0.08}).addTo(m);
  ${readOnly ? '' : "m.fitBounds(campus.getBounds(),{padding:[20,20]});m.setMaxBounds(campus.getBounds().pad(0.3));"}
  var marker=${value ? `L.marker([${lat},${lon}]).addTo(m)` : 'null'};
  ${MAP_RECENTER_SCRIPT}
  function contains(lat,lon){var hit=false;for(var i=0,j=boundary.length-1;i<boundary.length;j=i++){var y1=boundary[j][0],x1=boundary[j][1],y2=boundary[i][0],x2=boundary[i][1];var cross=(lon-x1)*(y2-y1)-(lat-y1)*(x2-x1);if(Math.abs(cross)<1e-12&&lon>=Math.min(x1,x2)-1e-10&&lon<=Math.max(x1,x2)+1e-10&&lat>=Math.min(y1,y2)-1e-10&&lat<=Math.max(y1,y2)+1e-10)return true;if((y1>lat)!=(y2>lat)&&lon<(x2-x1)*(lat-y1)/(y2-y1)+x1)hit=!hit;}return hit;}
  ${readOnly ? '' : `m.on('click',function(e){if(!contains(e.latlng.lat,e.latlng.lng)){${send}(JSON.stringify({outside:true}));return;}if(marker)marker.remove();marker=L.marker(e.latlng).addTo(m);${send}(JSON.stringify({latitude:e.latlng.lat,longitude:e.latlng.lng}));});`}
  }
  </script></body></html>`
}
