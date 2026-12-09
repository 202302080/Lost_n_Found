import { useEffect, useMemo, useRef, useState } from 'react'
import { Image, Platform, Text, TextInput, TouchableOpacity, View } from 'react-native'
import * as ImagePicker from 'expo-image-picker'
import { CameraView, useCameraPermissions } from 'expo-camera'
import SheetFormScrollView from './SheetFormScrollView'
import { Ionicons } from '@expo/vector-icons'
import Svg, { Path, Rect } from 'react-native-svg'
import qrcode from 'qrcode-generator'
import { C, ui } from './AppUI'
import { errorMessage } from '../lib/errors'
import { supabase } from '../lib/supabase'
import { removeImage, uploadImage } from '../lib/data'
import { useUser } from '../hooks/useUser'
import { clearHandoverCode, readHandoverCode, writeHandoverCode } from '../lib/handoverCodeStorage'
import MapSheet from './MapSheet'

const MAX_PROOFS = 3
const PROOF_TYPES = ['image/jpeg', 'image/png', 'image/webp']

function QRCode({ value }) {
  const qr = useMemo(() => { const next = qrcode(0, 'M'); next.addData(value); next.make(); return next }, [value])
  const count = qr.getModuleCount()
  let path = ''
  for (let row = 0; row < count; row++) for (let column = 0; column < count; column++) if (qr.isDark(row, column)) path += `M${column + 4} ${row + 4}h1v1h-1z`
  return <Svg width={220} height={220} viewBox={`0 0 ${count + 8} ${count + 8}`} accessible accessibilityLabel="Handover QR code"><Rect width={count + 8} height={count + 8} fill="white" /><Path d={path} fill="black" /></Svg>
}

export default function HandoverDialog({ visible, recipient, claimId, active, onClose, onVerified }) {
  const { user } = useUser()
  const [permission, requestPermission] = useCameraPermissions()
  const [generated, setGenerated] = useState(null)
  const [status, setStatus] = useState(null)
  const [statusLoading, setStatusLoading] = useState(false)
  const [clockOffset, setClockOffset] = useState(0)
  const [storageNotice, setStorageNotice] = useState('')
  const [code, setCode] = useState('')
  const [scanner, setScanner] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now())
  const inFlight = useRef(false)
  const memoryCode = useRef(null)
  const memoryKey = useRef(null)
  const statusRequest = useRef(0)
  // Owner meetup photos: { uri, asset, path }. `path` is set once uploaded. The
  // server attaches them to the issued code and locks them when it is verified.
  const [proofs, setProofs] = useState([])
  const [note, setNote] = useState('')
  const proofsRef = useRef([]); proofsRef.current = proofs
  async function discardProofs() {
    const uploaded = proofsRef.current.filter(proof => proof.path)
    proofsRef.current = []; setProofs([])
    await Promise.all(uploaded.map(proof => removeImage('handover-proofs', proof.path)))
  }
  async function addProof() {
    if (inFlight.current || proofs.length >= MAX_PROOFS) return
    setError('')
    try {
      // Native devices take a fresh photo at the handover; the web has no camera flow here.
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestCameraPermissionsAsync()
        if (!permission.granted) { setError('Camera access is needed to take a meetup photo. Please allow it in your device settings.'); return }
      }
      const result = Platform.OS === 'web'
        ? await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 })
        : await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 })
      const asset = result.canceled ? null : result.assets?.[0]
      if (!asset) return
      if (asset.mimeType && !PROOF_TYPES.includes(asset.mimeType)) { setError('Please use a JPEG, PNG or WebP photo.'); return }
      if (asset.fileSize > 10 * 1024 * 1024) { setError('Each photo must be 10 MB or less.'); return }
      setProofs(previous => previous.length >= MAX_PROOFS ? previous : [...previous, { uri: asset.uri, asset, path: null }])
    } catch { setError('Could not open your camera. Check camera access and try again.') }
  }
  async function removeProof(index) {
    if (inFlight.current) return
    const proof = proofs[index]
    setProofs(previous => previous.filter((_, i) => i !== index))
    if (proof?.path) removeImage('handover-proofs', proof.path)
  }
  // Uploads any photos not yet stored and returns every path, in order.
  async function uploadProofs() {
    const next = [...proofsRef.current]
    for (let i = 0; i < next.length; i++) {
      if (!next[i].path) { next[i] = { ...next[i], path: await uploadImage('handover-proofs', user.id, next[i].asset, claimId) }; proofsRef.current = next; setProofs(next) }
    }
    return next.map(proof => proof.path)
  }
  async function refreshStatus(fallbackCode = null) {
    if (!user?.id || !claimId) return
    const revision = ++statusRequest.current
    setStatusLoading(true); setStatus(null); setError('')
    try {
      const { data, error: err } = await supabase.rpc('get_handover_code_status', { p_claim_id: claimId }).maybeSingle()
      if (err || !data) throw err || new Error('Status unavailable')
      const key = `${user.id}.${claimId}`
      let cached = fallbackCode || (memoryKey.current === key ? memoryCode.current : null)
      if (!cached) { try { cached = await readHandoverCode(user.id, claimId) } catch (_) {} }
      if (revision !== statusRequest.current) return
      const current = new Date(data.server_time).getTime()
      const expiry = new Date(data.expires_at).getTime()
      const matches = cached && /^\d{6}$/.test(cached.code) && /^[0-9a-f]{64}$/.test(cached.token) && expiry === new Date(cached.expires_at).getTime() && expiry > current && !data.verified
      if (!matches) { cached = null; memoryCode.current = null; memoryKey.current = null; clearHandoverCode(user.id, claimId).catch(() => {}) }
      else { memoryCode.current = cached; memoryKey.current = key }
      setClockOffset(current - Date.now()); setNow(Date.now()); setStatus(data); setGenerated(matches ? cached : null)
    } catch (err) { if (revision === statusRequest.current) { setGenerated(null); setError(errorMessage(err, 'Could not check the handover code. Please try again.')) } }
    finally { if (revision === statusRequest.current) setStatusLoading(false) }
  }
  useEffect(() => {
    if (!visible) { statusRequest.current++; setCode(''); setScanner(false); setError(''); setNote(''); discardProofs(); return }
    setNow(Date.now())
    if (recipient) refreshStatus()
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [visible, recipient, claimId, user?.id])
  useEffect(() => {
    if (active !== false || !user?.id || !claimId) return
    memoryCode.current = null; memoryKey.current = null; setGenerated(null); setStatus(null); clearHandoverCode(user.id, claimId).catch(() => {})
  }, [active, user?.id, claimId])
  useEffect(() => {
    if (!generated || !user?.id || !claimId) return
    const delay = Math.max(0, new Date(generated.expires_at).getTime() - (Date.now() + clockOffset))
    const timer = setTimeout(() => { memoryCode.current = null; memoryKey.current = null; setGenerated(null); clearHandoverCode(user.id, claimId).catch(() => {}) }, delay)
    return () => clearTimeout(timer)
  }, [generated, user?.id, claimId, clockOffset])
  const serverNow = now + clockOffset
  const expiryTime = status?.expires_at ? new Date(status.expires_at).getTime() : 0
  const availableTime = status?.next_available_at ? new Date(status.next_available_at).getTime() : 0
  const activeCode = !!expiryTime && expiryTime > serverNow && !status?.verified
  const waiting = availableTime > serverNow
  const remaining = time => { const seconds = Math.max(0, Math.ceil((time - serverNow) / 1000)); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` }
  async function generate() {
    if (inFlight.current) return
    if (!proofsRef.current.length && !status?.proof_count) { setError('Take at least one meetup photo first.'); return }
    inFlight.current = true; setBusy(true); setError('')
    try {
      let paths = null
      if (proofsRef.current.length) {
        try { paths = await uploadProofs() } catch (err) { setError(errorMessage(err, 'Could not upload your meetup photos. Check your connection and try again.')); return }
      }
      const { data, error: err } = await supabase.rpc('generate_handover_code', { p_claim_id: claimId, p_proof_paths: paths, p_note: note.trim() || null })
      if (err) throw err
      if (!data?.[0]?.code || !data[0].token) throw new Error('Missing code')
      // The server holds these photos with the code now; do not delete them on close.
      proofsRef.current = []; setProofs([]); setNote('')
      memoryCode.current = data[0]; memoryKey.current = `${user.id}.${claimId}`; setStorageNotice('')
      try { await writeHandoverCode(user.id, claimId, data[0]) } catch (_) { setStorageNotice('This device could not save the code securely. Keep this screen open until the handover is complete.') }
      await refreshStatus(data[0])
    } catch (err) {
      if (err?.message === 'HANDOVER_CODE_WAIT') await refreshStatus()
      else if (String(err?.message || '').startsWith('ACTION_NOTE_')) setError(errorMessage(err))
      else if (err?.message === 'HANDOVER_PROOF_REQUIRED') setError('Take at least one meetup photo first.')
      else if (err?.message === 'HANDOVER_PROOF_INVALID') { setProofs(previous => previous.map(proof => ({ ...proof, path: null }))); setError('Your meetup photos could not be attached. Please try again.') }
      else setError(errorMessage(err, 'Could not generate a handover code. Please try again.'))
    }
    finally { inFlight.current = false; setBusy(false) }
  }
  async function verify(value, qr = false) {
    if (inFlight.current) return
    if (!qr && !/^\d{6}$/.test(value)) { setError('Enter the six-digit code.'); return }
    let token = null
    if (qr) {
      const prefix = `foundit-handover-v1:${claimId}:`
      if (!value.startsWith(prefix) || !/^[0-9a-f]{64}$/.test(value.slice(prefix.length))) { setScanner(false); setError('This QR code is not for this handover.'); return }
      token = value.slice(prefix.length)
    }
    inFlight.current = true; setBusy(true); setError(''); setScanner(false)
    try {
      const { data, error: err } = await supabase.rpc('verify_handover_code', { p_claim_id: claimId, p_code: qr ? null : value, p_token: token, p_note: note.trim() || null })
      if (err) throw err
      if (data !== 'completed' && data !== 'verified') { setError(data === 'rate_limited' ? 'Too many attempts. Wait 10 minutes before trying again.' : data === 'expired' ? 'This code is unavailable or expired. Ask the owner to take a meetup photo and show a new code.' : 'That code is incorrect. Check it and try again.'); return }
      setNote('')
      onVerified()
    } catch (err) {
      if (String(err?.message || '').startsWith('ACTION_NOTE_')) setError(errorMessage(err))
      else if (err?.message === 'HANDOVER_PROOF_INVALID') setError('The owner’s meetup photos are unavailable. Ask them to take a new photo and show a new code.')
      else setError(errorMessage(err, 'Could not verify the handover. Please try again.'))
    }
    finally { inFlight.current = false; setBusy(false) }
  }
  async function openScanner() {
    setError('')
    const result = permission?.granted ? permission : await requestPermission()
    if (!result.granted) { setError('Camera access is unavailable. Enter the six-digit code instead.'); return }
    setScanner(true)
  }
  const hasProof = proofs.length > 0 || status?.proof_count > 0
  const close = () => { if (!inFlight.current) onClose() }
  const footer = scanner ? <TouchableOpacity style={ui.outline} onPress={() => setScanner(false)} accessibilityRole="button"><Text style={{ color: C.green, fontWeight: '700' }}>Enter code instead</Text></TouchableOpacity> : recipient && error && !status ? <TouchableOpacity style={ui.outline} onPress={() => refreshStatus()} accessibilityRole="button"><Text style={{ color: C.green, fontWeight: '700' }}>Retry</Text></TouchableOpacity> : recipient && activeCode ? <TouchableOpacity style={ui.outline} onPress={close} accessibilityRole="button"><Text style={{ color: C.green, fontWeight: '700' }}>Close</Text></TouchableOpacity> : <TouchableOpacity style={[ui.button, (busy || statusLoading || (recipient && (waiting || !hasProof))) && { opacity: 0.55 }]} onPress={recipient ? generate : () => verify(code)} disabled={busy || statusLoading || (recipient && (waiting || !hasProof))} accessibilityRole="button"><Text style={ui.buttonText}>{busy || statusLoading ? 'Please wait...' : recipient ? (waiting ? `New code in ${remaining(availableTime)}` : '2. Show handover code') : 'Confirm handover'}</Text></TouchableOpacity>
  return <MapSheet visible={visible} onClose={close} title={scanner ? 'Scan handover code' : recipient ? 'Proof of meetup' : 'Hand over item'} keyboardAware dismissDisabled={busy} maxSheetHeight={620} footer={footer}>
      {scanner ? <View style={{ flex: 1, paddingHorizontal: 16, paddingBottom: 12 }}><CameraView style={{ flex: 1, borderRadius: 14, overflow: 'hidden' }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={result => verify(result.data, true)} /><Text style={[ui.muted, { textAlign: 'center', paddingTop: 12 }]}>Point your camera at the owner’s QR code.</Text></View> : <SheetFormScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
        <View style={[ui.row, { backgroundColor: C.sage, borderRadius: 12, padding: 12, marginBottom: 18, gap: 10, alignItems: 'flex-start' }]}><Ionicons name="shield-checkmark-outline" size={20} color={C.green} /><Text style={{ flex: 1, color: C.green, lineHeight: 20 }}>{recipient ? 'Show your code only after you have the item and have checked it.' : 'Scan or enter the owner’s code only after giving them the item. This completes the handover.'}</Text></View>
        {recipient ? <>
          {statusLoading ? <Text style={[ui.muted, { marginVertical: 32, textAlign: 'center' }]}>Checking your code...</Text> : generated && activeCode ? <View style={{ alignItems: 'center', marginVertical: 24 }}><View style={{ backgroundColor: 'white', padding: 8, borderRadius: 12 }}><QRCode value={`foundit-handover-v1:${claimId}:${generated.token}`} /></View><Text accessibilityLabel={`Handover code ${generated.code.split('').join(' ')}`} style={{ color: C.text, fontWeight: '800', fontSize: 30, letterSpacing: 6, marginTop: 18 }}>{generated.code}</Text><Text style={[ui.muted, { marginTop: 8 }]}>Expires in {remaining(expiryTime)}</Text></View> : <View style={{ alignItems: 'center', paddingVertical: 34 }}><Ionicons name="qr-code-outline" size={64} color={C.green} /><Text style={[ui.muted, { marginTop: 12, textAlign: 'center', lineHeight: 20 }]}>{!status ? 'Your code is unavailable.' : activeCode ? `If you still have the code, reopen it on the device where it was created. Otherwise, you can request a new one in ${remaining(availableTime)}.` : waiting ? `The code expired. You can generate another in ${remaining(availableTime)}.` : 'Take a meetup photo, then show your code for the finder to scan or enter.'}</Text></View>}
          {!statusLoading && !!status && !(generated && activeCode) && !waiting && <>
            <Text accessibilityRole="header" style={[ui.heading, { fontSize: 16 }]}>1. Take a meetup photo</Text>
            <Text style={[ui.muted, { lineHeight: 20, marginTop: 4, marginBottom: 12 }]}>Take 1–{MAX_PROOFS} photos at the meetup showing the item with you. They’re locked when the finder verifies your code, can’t be changed, and are visible to both of you and administrators.</Text>
            {!proofs.length && status.proof_count > 0 && <Text style={[ui.muted, { lineHeight: 20, marginBottom: 10 }]}>Your {status.proof_count === 1 ? 'photo' : `${status.proof_count} photos`} from your last code will be used again. Take new photos to replace them.</Text>}
            <View style={[ui.row, { gap: 10, flexWrap: 'wrap', marginBottom: 6 }]}>
            {proofs.map((proof, index) => <View key={`${proof.uri}-${index}`} style={{ width: 84, height: 84 }}>
              <Image source={{ uri: proof.uri }} accessibilityLabel={`Meetup photo ${index + 1}`} style={{ width: '100%', height: '100%', borderRadius: 12, backgroundColor: C.line }} />
              <TouchableOpacity onPress={() => removeProof(index)} disabled={busy} accessibilityRole="button" accessibilityLabel={`Remove meetup photo ${index + 1}`} hitSlop={8} style={{ position: 'absolute', top: -6, right: -6, width: 26, height: 26, borderRadius: 13, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="close" size={16} color="white" /></TouchableOpacity>
            </View>)}
            {proofs.length < MAX_PROOFS && <TouchableOpacity onPress={addProof} disabled={busy} accessibilityRole="button" accessibilityLabel={Platform.OS === 'web' ? 'Add meetup photo' : 'Take meetup photo'} style={{ width: 84, height: 84, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: '#a6baa8', backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', gap: 2 }}><Ionicons name="camera-outline" size={24} color={C.green} /><Text style={{ color: C.green, fontWeight: '700', fontSize: 12 }}>{Platform.OS === 'web' ? 'Add photo' : 'Take photo'}</Text></TouchableOpacity>}
            </View>
            <Text style={[ui.label, { marginTop: 14 }]}>Message to the finder <Text style={[ui.muted, { fontWeight: '400' }]}>(optional)</Text></Text>
            <TextInput value={note} onChangeText={value => setNote(value.slice(0, 500))} editable={!busy} multiline maxLength={500} placeholder="e.g. Thank you so much for returning it!" placeholderTextColor={C.muted} accessibilityLabel="Optional message to the finder" style={[ui.input, { minHeight: 72, textAlignVertical: 'top', paddingTop: 12 }]} />
            <Text style={[ui.muted, { fontSize: 12, marginTop: 6 }]}>Sent in your private conversation once the handover is complete. {note.length}/500</Text>
            {!hasProof && <Text style={[ui.muted, { lineHeight: 20, marginTop: 12 }]}>Take a meetup photo first to show your code.</Text>}
          </>}
          {!!storageNotice && <Text style={[ui.muted, { lineHeight: 20 }]}>{storageNotice}</Text>}
        </> : <>
          <Text style={[ui.muted, { lineHeight: 21, marginBottom: 16 }]}>The owner takes a meetup photo and then shows you a code. Scanning or entering it confirms the item is back with them.</Text>
          <Text style={[ui.label, { marginTop: 0 }]}>Message to the owner <Text style={[ui.muted, { fontWeight: '400' }]}>(optional)</Text></Text>
          <TextInput value={note} onChangeText={value => setNote(value.slice(0, 500))} editable={!busy} multiline maxLength={500} placeholder="e.g. Glad it’s back with you!" placeholderTextColor={C.muted} accessibilityLabel="Optional message to the owner" style={[ui.input, { minHeight: 72, textAlignVertical: 'top', paddingTop: 12 }]} />
          <Text style={[ui.muted, { fontSize: 12, marginTop: 6 }]}>Sent in your private conversation once the code is verified. {note.length}/500</Text>
          <TouchableOpacity style={[ui.button, { marginTop: 18 }, busy && { opacity: 0.55 }]} onPress={openScanner} disabled={busy} accessibilityRole="button" accessibilityState={{ disabled: busy }}><Text style={ui.buttonText}>Scan QR code</Text></TouchableOpacity>
          <Text style={[ui.label, { marginTop: 20 }]}>Or enter the 6-digit code</Text><TextInput value={code} editable={!busy} onChangeText={value => setCode(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} style={ui.input} accessibilityLabel="Six-digit handover code" placeholder="000000" />
        </>}
        {!!error && <Text style={[ui.error, { marginTop: 14 }]} accessibilityLiveRegion="polite">{error}</Text>}
        <Text style={[ui.muted, { marginTop: 16, lineHeight: 20, fontSize: 13 }]}>{recipient ? 'When the finder verifies your code, your photos are locked and the item is marked as returned.' : 'Verifying completes the handover and locks the owner’s meetup photos.'}</Text>
      </SheetFormScrollView>}
  </MapSheet>
}
