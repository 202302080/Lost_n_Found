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
