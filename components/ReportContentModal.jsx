import { useEffect, useState } from 'react'
import { Modal, Text, TextInput, TouchableOpacity, View } from 'react-native'
import KeyboardDialog from './KeyboardDialog'
import { C, ui } from './AppUI'
import { useToast, useToastModal } from './Toast'
import { errorMessage } from '../lib/errors'
import { supabase } from '../lib/supabase'

export default function ReportContentModal({ claimId, target, onClose }) {
  const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const toast = useToast()
  useToastModal(!!target)
  useEffect(() => { if (target) { setReason(''); setError('') } }, [target])
  async function submit() {
    if (reason.trim().length < 5) { setError('Please enter at least 5 characters.'); return }
    setBusy(true); setError('')
    try { const { error: err } = await supabase.rpc('report_claim_content', { p_claim_id: claimId, p_message_id: target.messageId || null, p_reason: reason.trim() }); if (err) throw err; onClose(); toast('Report submitted.') }
    catch (e) { const message = errorMessage(e, 'Could not submit the report. Please try again.'); setError(message); toast(message, 'error') }
    finally { setBusy(false) }
  }
  return <Modal visible={!!target} transparent animationType="fade" onRequestClose={onClose}><KeyboardDialog active={!!target}><View accessibilityViewIsModal style={[ui.card, { padding: 18 }]}><Text style={ui.heading}>Report {target?.messageId ? 'message' : 'response'}</Text><Text style={[ui.muted, { marginVertical: 12, lineHeight: 20 }]}>Only the selected {target?.messageId ? 'message' : 'initial response'} and your reason will be shared with the app administrators.</Text><TextInput multiline maxLength={1000} value={reason} onChangeText={setReason} placeholder="What happened?" accessibilityLabel="Reason for reporting" style={[ui.input, { minHeight: 90, textAlignVertical: 'top' }]} />{!!error && <Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>}<TouchableOpacity style={[ui.button, { marginTop: 12 }]} disabled={busy} onPress={submit} accessibilityRole="button"><Text style={ui.buttonText}>{busy ? 'Submitting...' : 'Submit report'}</Text></TouchableOpacity><TouchableOpacity style={[ui.outline, { marginTop: 8 }]} disabled={busy} onPress={onClose} accessibilityRole="button"><Text style={{ color: C.text }}>Cancel</Text></TouchableOpacity></View></KeyboardDialog></Modal>
}
