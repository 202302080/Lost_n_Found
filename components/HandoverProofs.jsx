import { useCallback, useEffect, useRef, useState } from 'react'
import { Image, ScrollView, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { C, ui } from './AppUI'
import PhotoPreview from './PhotoPreview'
import { imageUrl } from '../lib/data'
import { supabase } from '../lib/supabase'

// Locked handover proof for a request, newest verification first. Shown to both
// participants and administrators; renders nothing until proof exists.
export default function HandoverProofs({ claimId, uploaderName, viewerId, refreshKey }) {
  const [proofs, setProofs] = useState([])
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(null)
  const request = useRef(0)
  const load = useCallback(async () => {
    if (!claimId) return
    const current = ++request.current
    try {
      const { data, error: err } = await supabase.rpc('get_handover_proofs', { p_claim_id: claimId })
      if (err) throw err
      const rows = await Promise.all((data || []).map(async row => ({ ...row, urls: await Promise.all(row.image_paths.map(path => imageUrl('handover-proofs', path))) })))
      if (current === request.current) { setProofs(rows); setError('') }
    } catch (_) { if (current === request.current) setError('Could not load the handover proof.') }
  }, [claimId])
  useEffect(() => { load() }, [load, refreshKey])
  if (!proofs.length && !error) return null
  return <View style={[ui.card, { padding: 14, marginTop: 12 }]}>
    <View style={[ui.row, { gap: 8 }]}><Ionicons name="lock-closed-outline" size={18} color={C.green} /><Text accessibilityRole="header" style={[ui.heading, { fontSize: 16, flex: 1 }]}>Proof of meetup</Text></View>
    {!!error && <View style={[ui.row, { gap: 10, marginTop: 8 }]}><Text style={[ui.error, { flex: 1, marginVertical: 0 }]}>{error}</Text><TouchableOpacity accessibilityRole="button" onPress={load}><Text style={{ color: C.green, fontWeight: '700' }}>Retry</Text></TouchableOpacity></View>}
    {proofs.map(proof => <View key={proof.id} style={{ marginTop: 10 }}>
      <Text style={[ui.muted, { fontSize: 13, lineHeight: 19 }]}>Taken by {proof.uploader_id === viewerId ? 'you' : uploaderName || 'a participant'} and locked when the code was verified on {new Date(proof.verified_at).toLocaleString()}.</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingTop: 10 }}>
        {proof.urls.map((url, index) => <TouchableOpacity key={proof.image_paths[index]} disabled={!url} onPress={() => setPreview({ urls: proof.urls.filter(Boolean), index: proof.urls.slice(0, index).filter(Boolean).length })} accessibilityRole="button" accessibilityLabel={`View proof photo ${index + 1}`} style={{ width: 96, height: 96, borderRadius: 12, overflow: 'hidden', backgroundColor: C.group, alignItems: 'center', justifyContent: 'center' }}>
          {url ? <Image source={{ uri: url }} style={{ width: '100%', height: '100%' }} /> : <Ionicons name="image-outline" size={24} color={C.muted} />}
        </TouchableOpacity>)}
      </ScrollView>
    </View>)}
    <PhotoPreview photos={preview?.urls || []} index={preview ? preview.index : null} onClose={() => setPreview(null)} />
  </View>
}
