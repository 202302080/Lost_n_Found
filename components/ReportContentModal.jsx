import { useEffect, useRef, useState } from 'react'
import { Keyboard, Pressable, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native'
import SheetFormScrollView from './SheetFormScrollView'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import MapSheet from './MapSheet'
import { C, ui } from './AppUI'
import { ToastHost, useToast, useToastModal } from './Toast'
import { errorMessage } from '../lib/errors'
import { REPORT_CATEGORIES, reportCategoryLabel } from '../lib/reportCategories'
import { supabase } from '../lib/supabase'

const MIN_REASON_LENGTH = 5

export default function ReportContentModal({ claimId, postId, target, onClose }) {
  const [reason, setReason] = useState(''); const [category, setCategory] = useState(''); const [categoryOpen, setCategoryOpen] = useState(false); const [success, setSuccess] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const toast = useToast(); const router = useRouter()
  const reasonLength = Array.from(reason.trim()).length
  const submitting = useRef(false)
  const bodyRef = useRef(null); const categoryRef = useRef(null)
  const [bodyHeight, setBodyHeight] = useState(0); const [menuTop, setMenuTop] = useState(8)
  const openCategories = () => {
    if (categoryOpen) { setCategoryOpen(false); return }
    Keyboard.dismiss()
    categoryRef.current?.measureInWindow?.((_x, y, _width, height) => {
      bodyRef.current?.measureInWindow?.((_bodyX, bodyY, _bodyWidth, measuredHeight) => {
        const menuHeight = Math.min(250, Math.max(0, measuredHeight - 16))
        setMenuTop(Math.max(8, Math.min(y + height - bodyY + 4, measuredHeight - menuHeight - 8)))
        setCategoryOpen(true)
      })
    })
  }
  useToastModal(!!target || success)
  useEffect(() => { if (target) { setReason(''); setCategory(''); setCategoryOpen(false); setError(''); setSuccess(false) } }, [target])
  async function submit() {
    if (submitting.current) return
    if (!category) { setError('Choose the problem that best describes your report.'); return }
    if (reasonLength < MIN_REASON_LENGTH) { setError(`Please describe the reason in at least ${MIN_REASON_LENGTH} characters.`); return }
    submitting.current = true; setBusy(true); setError('')
    try { const { error: err } = postId ? await supabase.from('post_reports').insert({ post_id: postId, reason: reason.trim(), category }) : await supabase.rpc('report_claim_content_categorized', { p_claim_id: claimId, p_message_id: target.messageId || null, p_reason: reason.trim(), p_category: category }); if (err) throw err; Keyboard.dismiss(); setSuccess(true) }
    catch (e) { const message = e?.code === '23505' && postId ? 'You have already reported this post.' : errorMessage(e, 'Could not submit the report. Please try again.'); setError(message); toast(message, 'error') }
    finally { submitting.current = false; setBusy(false) }
  }
  const close = () => { setSuccess(false); onClose() }
  const footer = success ? <View style={{ gap: 8 }}><TouchableOpacity style={ui.button} accessibilityRole="button" onPress={() => { close(); router.push('/(dashboard)/my-reports') }}><Text style={ui.buttonText}>View my reports</Text></TouchableOpacity><TouchableOpacity style={ui.outline} accessibilityRole="button" onPress={close}><Text style={{ color: C.text, fontWeight: '700' }}>Done</Text></TouchableOpacity></View> : <TouchableOpacity style={ui.button} disabled={busy} onPress={submit} accessibilityRole="button"><Text style={ui.buttonText}>{busy ? 'Submitting...' : 'Submit report'}</Text></TouchableOpacity>
  return <MapSheet visible={!!target} onClose={close} title={success ? 'Report submitted' : postId ? 'Report post' : target?.messageId ? 'Report message' : 'Report response'} keyboardAware dismissDisabled={busy} confirmDiscard={!success && (!!reason.trim() || !!category)} maxSheetHeight={560} footer={footer}>
    {success ? <View style={{ flex: 1, paddingHorizontal: 16, paddingTop: 12 }}><View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: C.sage, alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}><Ionicons name="checkmark" size={26} color={C.green} /></View><Text style={[ui.muted, { lineHeight: 21 }]}>Your report has been recorded for review. You can find it in My reports.</Text></View> : <View ref={bodyRef} collapsable={false} onLayout={event => setBodyHeight(event.nativeEvent.layout.height)} style={{ flex: 1 }}><SheetFormScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
      <View style={{ backgroundColor: C.group, borderRadius: 12, padding: 12, marginBottom: 8 }}><Text style={{ color: C.green, fontSize: 12, fontWeight: '700', marginBottom: 4 }}>{postId ? 'POST BEING REPORTED' : target?.messageId ? 'MESSAGE BEING REPORTED' : 'RESPONSE BEING REPORTED'}</Text><Text style={{ color: C.text, lineHeight: 20 }} numberOfLines={3}>{target?.text || (postId ? 'Selected post' : target?.messageId ? 'Selected message' : 'Selected response')}</Text></View>
      <Text style={ui.label}>What is the problem?</Text><TouchableOpacity ref={categoryRef} accessibilityRole="button" accessibilityLabel={category ? `Problem: ${reportCategoryLabel(category)}` : 'Choose a problem'} accessibilityState={{ expanded: categoryOpen, disabled: busy }} disabled={busy} onPress={openCategories} style={[ui.input, ui.row, { justifyContent: 'space-between', gap: 10 }]}><Text style={{ flex: 1, color: category ? C.text : C.muted }}>{category ? reportCategoryLabel(category) : 'Select a problem'}</Text><Ionicons name={categoryOpen ? 'chevron-up' : 'chevron-down'} size={20} color={C.muted} /></TouchableOpacity>
      <Text style={ui.label}>Reason for reporting</Text><TextInput multiline maxLength={1000} value={reason} onChangeText={setReason} placeholder="What happened?" accessibilityLabel="Reason for reporting" accessibilityHint="Enter at least 5 characters, excluding leading and trailing spaces." editable={!busy} style={[ui.input, { minHeight: 110, textAlignVertical: 'top' }]} />
      <Text style={[ui.muted, { marginTop: 6, fontSize: 12, lineHeight: 18 }]}>{reasonLength} / 1000 characters - At least {MIN_REASON_LENGTH} required</Text>
      {!!error && <Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>}
      <Text style={[ui.muted, { marginTop: 12, fontSize: 12, lineHeight: 18 }]}>Only this {postId ? 'post' : target?.messageId ? 'message' : 'response'} and your report are shared with administrators. In immediate danger, contact emergency services or trusted campus staff.</Text>
    </SheetFormScrollView>{categoryOpen && <><Pressable accessibilityRole="button" accessibilityLabel="Close problem options" onPress={() => setCategoryOpen(false)} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 1 }} /><View accessibilityViewIsModal style={{ position: 'absolute', top: menuTop, left: 16, right: 16, maxHeight: Math.max(0, Math.min(250, bodyHeight - menuTop - 8)), borderWidth: 1, borderColor: C.line, borderRadius: 12, backgroundColor: C.card, zIndex: 2, elevation: 8, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } }}><ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled>{REPORT_CATEGORIES.map((item, index) => <TouchableOpacity key={item.value} accessibilityRole="radio" accessibilityState={{ checked: category === item.value }} onPress={() => { setCategory(item.value); setCategoryOpen(false); setError('') }} style={[ui.row, { minHeight: 48, paddingHorizontal: 14, gap: 8, borderBottomWidth: index === REPORT_CATEGORIES.length - 1 ? 0 : 1, borderBottomColor: C.line }]}><Text style={{ color: C.text, flex: 1 }}>{item.label}</Text>{category === item.value && <Ionicons name="checkmark" size={19} color={C.green} />}</TouchableOpacity>)}</ScrollView></View></>}<ToastHost /></View>}
  </MapSheet>
}
