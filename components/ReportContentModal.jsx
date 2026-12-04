import { useEffect, useRef, useState } from 'react'
import { Keyboard, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import MapSheet from './MapSheet'
import { C, ui } from './AppUI'
import { ToastHost, useToast, useToastModal } from './Toast'
import { errorMessage } from '../lib/errors'
import { REPORT_CATEGORIES, reportCategoryLabel } from '../lib/reportCategories'
import { supabase } from '../lib/supabase'

export default function ReportContentModal({ claimId, target, onClose }) {
  const [reason, setReason] = useState(''); const [category, setCategory] = useState(''); const [categoryOpen, setCategoryOpen] = useState(false); const [success, setSuccess] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const toast = useToast(); const router = useRouter()
  const submitting = useRef(false)
  useToastModal(!!target || success)
  useEffect(() => { if (target) { setReason(''); setCategory(''); setCategoryOpen(false); setError(''); setSuccess(false) } }, [target])
  async function submit() {
    if (submitting.current) return
    if (!category) { setError('Choose the problem that best describes your report.'); return }
    if (reason.trim().length < 5) { setError('Please enter at least 5 characters.'); return }
    submitting.current = true; setBusy(true); setError('')
    try { const { error: err } = await supabase.rpc('report_claim_content_categorized', { p_claim_id: claimId, p_message_id: target.messageId || null, p_reason: reason.trim(), p_category: category }); if (err) throw err; Keyboard.dismiss(); setSuccess(true) }
    catch (e) { const message = errorMessage(e, 'Could not submit the report. Please try again.'); setError(message); toast(message, 'error') }
    finally { submitting.current = false; setBusy(false) }
  }
  const close = () => { setSuccess(false); onClose() }
  const footer = success ? <View style={{ gap: 8 }}><TouchableOpacity style={ui.button} accessibilityRole="button" onPress={() => { close(); router.push('/(dashboard)/my-reports') }}><Text style={ui.buttonText}>View my reports</Text></TouchableOpacity><TouchableOpacity style={ui.outline} accessibilityRole="button" onPress={close}><Text style={{ color: C.text, fontWeight: '700' }}>Done</Text></TouchableOpacity></View> : <TouchableOpacity style={ui.button} disabled={busy} onPress={submit} accessibilityRole="button"><Text style={ui.buttonText}>{busy ? 'Submitting...' : 'Submit report'}</Text></TouchableOpacity>
  return <MapSheet visible={!!target} onClose={close} title={success ? 'Report submitted' : target?.messageId ? 'Report message' : 'Report response'} keyboardAware dismissDisabled={busy} maxSheetHeight={560} footer={footer}>
    {success ? <View style={{ flex: 1, paddingHorizontal: 16, paddingTop: 12 }}><View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}><Ionicons name="checkmark" size={26} color={C.green} /></View><Text style={[ui.muted, { lineHeight: 21 }]}>Your report has been recorded for review. You can find it in My reports.</Text></View> :     <View style={{ flex: 1 }}><KeyboardAwareScrollView bottomOffset={64} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
      <Text style={[ui.muted, { marginBottom: 16, lineHeight: 21 }]}>Only the selected {target?.messageId ? 'message' : 'initial response'} and your reason will be shared with the app administrators.</Text>
      <Text style={ui.label}>What is the problem?</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel={category ? `Problem: ${reportCategoryLabel(category)}` : 'Choose a problem'} accessibilityState={{ expanded: categoryOpen, disabled: busy }} disabled={busy} onPress={() => setCategoryOpen(!categoryOpen)} style={[ui.input, ui.row, { justifyContent: 'space-between', gap: 10 }]}><Text style={{ flex: 1, color: category ? C.text : C.muted }}>{category ? reportCategoryLabel(category) : 'Select a problem'}</Text><Ionicons name={categoryOpen ? 'chevron-up' : 'chevron-down'} size={20} color={C.muted} /></TouchableOpacity>
      {categoryOpen && <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 12, marginTop: 6, backgroundColor: C.card, overflow: 'hidden' }}>{REPORT_CATEGORIES.map((item, index) => <TouchableOpacity key={item.value} accessibilityRole="radio" accessibilityState={{ checked: category === item.value }} onPress={() => { setCategory(item.value); setCategoryOpen(false); setError('') }} style={[ui.row, { minHeight: 44, paddingHorizontal: 14, gap: 8, borderBottomWidth: index === REPORT_CATEGORIES.length - 1 ? 0 : 1, borderBottomColor: C.line }]}><Text style={{ color: C.text, flex: 1 }}>{item.label}</Text>{category === item.value && <Ionicons name="checkmark" size={19} color={C.green} />}</TouchableOpacity>)}</View>}
      <Text style={ui.label}>Reason for reporting</Text><TextInput multiline maxLength={1000} value={reason} onChangeText={setReason} placeholder="What happened?" accessibilityLabel="Reason for reporting" editable={!busy} style={[ui.input, { minHeight: 120, textAlignVertical: 'top' }]} />
      {!!error && <Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>}
    </KeyboardAwareScrollView><ToastHost /></View>}
  </MapSheet>
}
