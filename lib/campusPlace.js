import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { errorMessage } from './errors'

// The server names a pin from known campus places; the same rule labels the
// saved post, so what the poster sees here is what everyone sees.
export function useCampusPlace(point) {
  const [state, setState] = useState({ name: null, loading: false, error: '' })
  const latitude = point?.latitude, longitude = point?.longitude
  useEffect(() => {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) { setState({ name: null, loading: false, error: '' }); return }
    let live = true
    setState({ name: null, loading: true, error: '' })
    supabase.rpc('describe_campus_location', { p_latitude: latitude, p_longitude: longitude }).then(({ data, error }) => {
      if (!live) return
      setState(error ? { name: null, loading: false, error: errorMessage(error, 'Could not name this location. You can still use the pin.') } : { name: data, loading: false, error: '' })
    })
    return () => { live = false }
  }, [latitude, longitude])
  return state
}

export const formatCoordinates = point => `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`
