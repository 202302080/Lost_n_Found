import { useEffect, useMemo, useRef, useState } from 'react'
import { Modal, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { KeyboardAvoidingView, KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import Svg, { Path, Rect } from 'react-native-svg'
import qrcode from 'qrcode-generator'
import { C, ui } from './AppUI'
import { errorMessage } from '../lib/errors'
import { footerBottomPadding } from '../lib/safeArea'
import { supabase } from '../lib/supabase'
import { useKeyboardOcclusion } from '../hooks/useKeyboardOcclusion'

function QRCode({ value }) {
  const qr = useMemo(() => { const next = qrcode(0, 'M'); next.addData(value); next.make(); return next }, [value])
  const count = qr.getModuleCount()
  let path = ''
  for (let row = 0; row < count; row++) for (let column = 0; column < count; column++) if (qr.isDark(row, column)) path += `M${column + 4} ${row + 4}h1v1h-1z`
  return <Svg width={220} height={220} viewBox={`0 0 ${count + 8} ${count + 8}`} accessible accessibilityLabel="Handover QR code"><Rect width={count + 8} height={count + 8} fill="white" /><Path d={path} fill="black" /></Svg>
}

export default function HandoverDialog({ visible, recipient, claimId, onClose, onVerified }) {
  const insets = useSafeAreaInsets()
  const { keyboardOpen } = useKeyboardOcclusion()
  const [footerHeight, setFooterHeight] = useState(0)
  const [permission, requestPermission] = useCameraPermissions()
  const [generated, setGenerated] = useState(null)
  const [code, setCode] = useState('')
  const [scanner, setScanner] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now())
  const inFlight = useRef(false)
  useEffect(() => { if (!visible) { setGenerated(null); setCode(''); setScanner(false); setError(''); return } const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer) }, [visible])
  const expired = generated && new Date(generated.expires_at).getTime() <= now
  async function generate() {
    if (inFlight.current) return
    inFlight.current = true; setBusy(true); setError('')
    try {
      const { data, error: err } = await supabase.rpc('generate_handover_code', { p_claim_id: claimId })
      if (err) throw err
      if (!data?.[0]?.code || !data[0].token) throw new Error('Missing code')
      setNow(Date.now()); setGenerated(data[0])
    } catch (err) { setError(errorMessage(err, 'Could not generate a handover code. Please try again.')) }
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
      const { data, error: err } = await supabase.rpc('verify_handover_code', { p_claim_id: claimId, p_code: qr ? null : value, p_token: token })
      if (err) throw err
      if (data !== 'verified') { setError(data === 'rate_limited' ? 'Too many attempts. Wait 10 minutes before trying again.' : data === 'expired' ? 'This code is unavailable or expired. Ask the recipient to generate a new one.' : 'That code is incorrect. Check it and try again.'); return }
      onVerified()
    } catch (err) { setError(errorMessage(err, 'Could not verify the handover. Please try again.')) }
    finally { inFlight.current = false; setBusy(false) }
  }
  async function openScanner() {
    setError('')
    const result = permission?.granted ? permission : await requestPermission()
    if (!result.granted) { setError('Camera access is unavailable. Enter the six-digit code instead.'); return }
    setScanner(true)
  }
  const close = () => { if (!inFlight.current) onClose() }
  return <Modal visible={visible} animationType="slide" onRequestClose={close}>
    <KeyboardAvoidingView style={[ui.page, { paddingTop: insets.top }]} behavior="padding" automaticOffset>
      <KeyboardAwareScrollView bottomOffset={footerHeight + 16} keyboardShouldPersistTaps="handled" contentContainerStyle={[ui.content, { paddingBottom: 24 }]}>
        <View style={[ui.row, { marginTop: 12, marginBottom: 22, gap: 8 }]}><TouchableOpacity onPress={close} disabled={busy} accessibilityRole="button" accessibilityLabel="Back" style={{ width: 44, height: 48, marginLeft: -10, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text accessibilityRole="header" style={[ui.title, { fontSize: 24, flex: 1 }]}>{recipient ? 'Receive item' : 'Hand over item'}</Text></View>
        {recipient ? <>
          <Text style={[ui.muted, { lineHeight: 21 }]}>Only show the code after you have received and checked the item. The other person can scan it or enter the six digits.</Text>
          {generated && !expired ? <View style={{ alignItems: 'center', marginVertical: 24 }}><View style={{ backgroundColor: 'white', padding: 8, borderRadius: 12 }}><QRCode value={`foundit-handover-v1:${claimId}:${generated.token}`} /></View><Text accessibilityLabel={`Handover code ${generated.code.split('').join(' ')}`} style={{ color: C.text, fontWeight: '800', fontSize: 30, letterSpacing: 6, marginTop: 18 }}>{generated.code}</Text><Text style={[ui.muted, { marginTop: 8 }]}>Expires in {Math.max(0, Math.ceil((new Date(generated.expires_at).getTime() - now) / 60_000))} min</Text></View> : <View style={{ alignItems: 'center', paddingVertical: 34 }}><Ionicons name="qr-code-outline" size={64} color={C.green} /><Text style={[ui.muted, { marginTop: 12 }]}>{expired ? 'This code expired.' : 'Your code will appear here.'}</Text></View>}
        </> : <>
          <Text style={[ui.muted, { lineHeight: 21, marginBottom: 18 }]}>Only continue after you have handed over the item. Scan the recipient’s QR code or enter their six-digit code.</Text>
          <TouchableOpacity style={ui.button} onPress={openScanner} disabled={busy} accessibilityRole="button"><Text style={ui.buttonText}>Scan QR code</Text></TouchableOpacity>
          <Text style={[ui.label, { marginTop: 24 }]}>Or enter the six-digit code</Text><TextInput value={code} onChangeText={value => setCode(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} style={ui.input} accessibilityLabel="Six-digit handover code" placeholder="000000" />
        </>}
        {!!error && <Text style={[ui.error, { marginTop: 14 }]} accessibilityLiveRegion="polite">{error}</Text>}
        <Text style={[ui.muted, { marginTop: 20, lineHeight: 20 }]}>The recipient must also confirm after the code is verified. Never share the code before receiving the item.</Text>
      </KeyboardAwareScrollView>
      <View onLayout={event => setFooterHeight(event.nativeEvent.layout.height)} style={{ backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.line, paddingHorizontal: 16, paddingTop: 10, paddingBottom: keyboardOpen ? 10 : footerBottomPadding(insets.bottom) }}><TouchableOpacity style={[ui.button, { width: '100%', maxWidth: 588, alignSelf: 'center' }]} onPress={recipient ? generate : () => verify(code)} disabled={busy} accessibilityRole="button"><Text style={ui.buttonText}>{busy ? 'Please wait...' : recipient ? (generated ? 'Generate a new code' : 'Generate handover code') : 'Confirm handover'}</Text></TouchableOpacity></View>
      <Modal visible={scanner} animationType="slide" onRequestClose={() => setScanner(false)}><View style={{ flex: 1, backgroundColor: '#111', paddingTop: insets.top }}><View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 56 }}><TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" onPress={() => setScanner(false)} style={{ width: 44, height: 44, justifyContent: 'center' }}><Ionicons name="chevron-back" size={24} color="white" /></TouchableOpacity><Text style={{ color: 'white', fontSize: 20, fontWeight: '700' }}>Scan handover code</Text></View><CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={result => verify(result.data, true)} /><Text style={{ color: 'white', textAlign: 'center', padding: 18, paddingBottom: Math.max(insets.bottom, 18) }}>Point your camera at the recipient’s QR code.</Text></View></Modal>
    </KeyboardAvoidingView>
  </Modal>
}
