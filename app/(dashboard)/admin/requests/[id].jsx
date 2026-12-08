import { useCallback, useRef, useState } from 'react'
import { ScrollView, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { PageHeader } from '../../../../components/AccountUI'
import {
  CaseSourceBadge, CaseStatusBadge, ClaimStatusBadge, HiddenResponseBadge,
  ItemStatusBadge, ItemTypeBadge, ReportCountBadge,
} from '../../../../components/admin/AdminBadges'
import { DetailSection, Fact, PersonRow } from '../../../../components/admin/AdminDetail'
import AdminActionSheet from '../../../../components/admin/AdminActionSheet'
import { C, ui } from '../../../../components/AppUI'
import { RequestDetailSkeleton } from '../../../../components/MotionUI'
import { useToast } from '../../../../components/Toast'
import { useIsAdmin } from '../../../../hooks/useIsAdmin'
import { auditActionLabel, caseSourceLabel, claimStatusLabel } from '../../../../lib/admin'
import { errorMessage } from '../../../../lib/errors'
import { supabase } from '../../../../lib/supabase'
import { footerBottomPadding } from '../../../../lib/safeArea'
import { useTabletLayout } from '../../../../lib/tabletLayout'

const SHEETS = {
  hide: { title: 'Hide initial response', label: 'Reason for hiding', placeholder: 'Why should this response be hidden?', submitLabel: 'Hide response', hint: 'The response is replaced with a placeholder for participants. The original is kept as moderation evidence and the requester is notified.' },
  restore: { title: 'Restore initial response', label: 'Reason for restoring', placeholder: 'Why can this response be shown again?', submitLabel: 'Restore response', hint: 'The original response returns for participants and the requester is notified.' },
}

export default function AdminRequest() {
  const { id } = useLocalSearchParams(); const router = useRouter(); const toast = useToast()
  const insets = useSafeAreaInsets(); const L = useTabletLayout({ portraitMaxWidth: 868 })
  const { isAdmin, loading: adminLoading, error: adminError } = useIsAdmin()
  const [payload, setPayload] = useState(null); const [loading, setLoading] = useState(true); const [error, setError] = useState('')
  const [sheet, setSheet] = useState(''); const [sheetError, setSheetError] = useState(''); const [actionBusy, setActionBusy] = useState(false)
  const revision = useRef(0)

  const load = useCallback(async () => {
    if (!isAdmin || typeof id !== 'string') return
    const request = ++revision.current
    setLoading(true); setError('')
    try {
      const { data, error: err } = await supabase.rpc('admin_get_claim', { p_claim_id: id })
      if (err) throw err
      if (request !== revision.current) return
      setPayload(data)
    } catch (e) { if (request === revision.current) setError(errorMessage(e, 'Could not load this request. Please try again.')) }
    finally { if (request === revision.current) setLoading(false) }
  }, [id, isAdmin])
  useFocusEffect(useCallback(() => {
    if (!adminLoading && isAdmin) load()
    return () => { revision.current++ }
  }, [adminLoading, isAdmin, load]))

  const goBack = () => router.canGoBack() ? router.back() : router.replace('/(dashboard)/admin/requests')
  const denied = !adminLoading && !isAdmin
  const claim = payload?.claim
  const post = payload?.post
  const hidden = !!claim?.details_hidden_at
  const cases = payload?.cases || []
  const recentAudit = (payload?.audit || []).slice(0, 3)
  const handover = payload?.handover || {}
  const posterConfirmed = !!claim?.poster_confirmed_at
  const requesterConfirmed = !!claim?.requester_confirmed_at
  const receipt = posterConfirmed && requesterConfirmed ? 'Both participants confirmed' : posterConfirmed ? 'Poster confirmed only' : requesterConfirmed ? 'Requester confirmed only' : 'Not confirmed yet'
  const codeValue = handover.has_code ? (handover.expires_at ? `Issued · expires ${new Date(handover.expires_at).toLocaleString()}` : 'Issued') : 'Not issued'
  const openAction = () => { if (!claim) return; setSheetError(''); setSheet(hidden ? 'restore' : 'hide') }

  async function submitSheet(text, valid) {
    if (actionBusy || !claim) return
    if (!valid) { setSheetError('Enter at least 5 characters.'); return }
    setActionBusy(true); setSheetError('')
    try {
      const { error: err } = sheet === 'hide'
        ? await supabase.rpc('admin_hide_claim_response', { p_claim_id: claim.id, p_reason: text })
        : await supabase.rpc('admin_restore_claim_response', { p_claim_id: claim.id, p_reason: text })
      if (err) throw err
      setSheet(''); toast(sheet === 'hide' ? 'Initial response hidden.' : 'Initial response restored.')
      await load()
    } catch (e) { setSheetError(errorMessage(e, 'Could not update this response.')) }
    finally { setActionBusy(false) }
  }

  const title = loading && !payload ? 'Request details' : (post?.item || 'Request details')

  return <View style={ui.page}>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={[ui.content, { paddingTop: 0, paddingBottom: 24, flexGrow: 1 }]}>
      <PageHeader title={title} onBack={goBack} />
      {adminError && <Text style={ui.error}>{adminError}</Text>}
      {denied && <View style={[ui.card, { padding: 18 }]}><Text style={ui.heading}>Administrator access required</Text><Text style={[ui.muted, { lineHeight: 21, marginTop: 6 }]}>This account is not on the administrator list.</Text></View>}
      {loading && !payload && !denied ? <RequestDetailSkeleton /> : null}
      {!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" onPress={load} style={[ui.outline, { marginBottom: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>}
      {payload && claim && <>
        <View style={[ui.row, { gap: 6, flexWrap: 'wrap', marginBottom: 14 }]}><ClaimStatusBadge status={claim.status} /><HiddenResponseBadge hidden={hidden} /><ReportCountBadge count={cases.length} /></View>

        <View style={[ui.card, { padding: 15 }]}>
          <View style={[ui.row, { gap: 6, flexWrap: 'wrap' }]}>{post ? <><ItemTypeBadge type={post.type} /><ItemStatusBadge status={post.status} /></> : <Text style={ui.muted}>The item is no longer available.</Text>}</View>
          <Text style={[ui.muted, { marginTop: 8, lineHeight: 20 }]}>Request {claimStatusLabel[claim.status] || claim.status} · Created {new Date(claim.created_at).toLocaleString()}</Text>
          <Text style={[ui.muted, { marginTop: 4, lineHeight: 20 }]}>{claim.message_count} {claim.message_count === 1 ? 'message' : 'messages'}{claim.last_message_at ? ` · Last activity ${new Date(claim.last_message_at).toLocaleString()}` : ' · No messages yet'}</Text>
          {post && <TouchableOpacity accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/admin/items/[id]', params: { id: post.id } })} style={[ui.row, { minHeight: 44, justifyContent: 'space-between', marginTop: 8, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }]}><Text style={{ color: C.green, fontWeight: '700' }}>View item</Text><Ionicons name="chevron-forward" size={18} color={C.green} /></TouchableOpacity>}
        </View>

        {cases.length > 0 && <DetailSection title="Related reports and cases">
          {cases.map(item => <TouchableOpacity key={item.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/admin/case/[id]', params: { id: item.id } })} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, marginTop: 10 }}>
            <View style={[ui.row, { gap: 6, flexWrap: 'wrap', marginBottom: 6 }]}><CaseSourceBadge source={item.source_kind} /><CaseStatusBadge status={item.status} /></View>
            <Text style={{ color: C.text, fontWeight: '600' }} numberOfLines={1}>{item.reason || caseSourceLabel[item.source_kind] || 'Moderation case'}</Text>
            <Text style={[ui.muted, { fontSize: 12, marginTop: 3 }]}>Reported by {item.reporter_name || 'CVSU user'} · {new Date(item.created_at).toLocaleDateString()}</Text>
          </TouchableOpacity>)}
        </DetailSection>}

        <DetailSection title="Initial response">
          <Text style={[ui.muted, { fontSize: 12, lineHeight: 18, marginBottom: 10 }]}>Only the opening response is available here. Conversation messages stay private.</Text>
          {hidden ? <View style={{ padding: 12, borderRadius: 10, backgroundColor: '#fdf3f1', borderWidth: 1, borderColor: '#e7c4bf' }}>
            <View style={[ui.row, { gap: 8, alignItems: 'flex-start' }]}><Ionicons name="eye-off-outline" size={19} color="#a63429" /><View style={{ flex: 1 }}><Text style={{ color: C.text, fontWeight: '700' }}>Hidden from participants</Text><Text style={[ui.muted, { lineHeight: 20, marginTop: 4 }]}>{claim.details_hidden_reason || 'No reason was recorded.'}</Text></View></View>
          </View> : <Text selectable style={{ color: C.text, lineHeight: 22 }}>{claim.details}</Text>}
          {hidden && <View style={{ marginTop: 12 }}><Text style={[ui.muted, { fontSize: 12, fontWeight: '700' }]}>ORIGINAL RESPONSE (ADMIN ONLY)</Text><Text selectable style={{ color: C.text, lineHeight: 22, marginTop: 6 }}>{claim.hidden_original_details || 'The original response is not available in the evidence log.'}</Text></View>}
        </DetailSection>

        <DetailSection title="Participants">
          <PersonRow label="Poster" person={payload.poster} onPress={payload.poster ? () => router.push({ pathname: '/(dashboard)/admin/users/[id]', params: { id: payload.poster.id } }) : undefined} />
          <PersonRow label="Requester" person={payload.requester} onPress={payload.requester ? () => router.push({ pathname: '/(dashboard)/admin/users/[id]', params: { id: payload.requester.id } }) : undefined} last />
        </DetailSection>

        <DetailSection title="Handover">
          <Text style={[ui.muted, { fontSize: 12, lineHeight: 18 }]}>Verification secrets are never shown. Only the handover state is available.</Text>
          <Fact label="Handover code" value={codeValue} />
          <Fact label="Code verified" value={handover.verified_at ? new Date(handover.verified_at).toLocaleString() : 'Not verified'} />
          <Fact label="Receipt" value={receipt} />
        </DetailSection>

        <DetailSection title="Admin activity">
          {recentAudit.length === 0 && <Text style={ui.muted}>No administrative actions yet.</Text>}
          {recentAudit.map((entry, index) => <View key={`${entry.created_at}-${index}`} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 9, marginTop: 9 }}>
            <Text style={{ color: C.text, fontWeight: '600' }}>{auditActionLabel[entry.action] || entry.action}</Text>
            <Text style={[ui.muted, { fontSize: 12, marginTop: 3 }]}>{entry.actor_name} · {new Date(entry.created_at).toLocaleString()}</Text>
          </View>)}
          <TouchableOpacity accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/admin/audit', params: { entity_type: 'claim', entity_id: claim.id } })} style={[ui.outline, { marginTop: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>View full audit log</Text></TouchableOpacity>
        </DetailSection>
      </>}
    </ScrollView>

    {payload && claim && !denied && <View style={{ borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg, paddingHorizontal: 16, paddingTop: 10, paddingBottom: footerBottomPadding(insets.bottom) }}>
      <View style={L.barStyle}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={hidden ? 'Restore initial response' : 'Hide initial response'} onPress={openAction} style={[ui.button, !hidden && { backgroundColor: '#a63429' }]}><Text style={ui.buttonText}>{hidden ? 'Restore initial response' : 'Hide initial response'}</Text></TouchableOpacity>
      </View>
    </View>}

    {!!sheet && SHEETS[sheet] && <AdminActionSheet visible onClose={() => { if (!actionBusy) setSheet('') }} title={SHEETS[sheet].title} label={SHEETS[sheet].label} placeholder={SHEETS[sheet].placeholder} submitLabel={SHEETS[sheet].submitLabel} hint={SHEETS[sheet].hint} busy={actionBusy} error={sheetError} onSubmit={submitSheet} />}
  </View>
}
