import { useCallback, useRef, useState } from 'react'
import { ScrollView, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { PageHeader } from '../../../../components/AccountUI'
import {
  CaseSourceBadge, CaseStatusBadge, ClaimStatusBadge, HiddenResponseBadge,
  ItemStatusBadge, ItemTypeBadge, ReportCountBadge, RestrictionBadge,
} from '../../../../components/admin/AdminBadges'
import AdminActionSheet from '../../../../components/admin/AdminActionSheet'
import { C, ui } from '../../../../components/AppUI'
import { RequestDetailSkeleton } from '../../../../components/MotionUI'
import { useToast } from '../../../../components/Toast'
import { useIsAdmin } from '../../../../hooks/useIsAdmin'
import {
  auditActionLabel, caseSourceLabel, claimStatusLabel, personName, restrictionLevelLabel,
} from '../../../../lib/admin'
import { errorMessage } from '../../../../lib/errors'
import { supabase } from '../../../../lib/supabase'

function Section({ title, subtitle, children }) {
  return <View style={{ marginBottom: 16 }}><Text accessibilityRole="header" style={[ui.heading, { fontSize: 17, marginBottom: 8 }]}>{title}</Text>{!!subtitle && <Text style={[ui.muted, { lineHeight: 20, marginBottom: 10 }]}>{subtitle}</Text>}<View style={[ui.card, { padding: 15, marginBottom: 0 }]}>{children}</View></View>
}

function Fact({ label, value }) {
  return <View style={{ marginTop: 8 }}><Text style={[ui.muted, { fontSize: 12 }]}>{label}</Text><Text style={{ color: C.text, fontSize: 15, fontWeight: '600', marginTop: 2 }}>{value || 'Not available'}</Text></View>
}

function Participant({ title, person, onOpen }) {
  return <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, marginTop: 10 }}>
    <Text style={[ui.muted, { fontSize: 12, fontWeight: '700' }]}>{title}</Text>
    {person ? <>
      <View style={[ui.row, { justifyContent: 'space-between', gap: 8, marginTop: 5 }]}><Text style={{ color: C.text, fontWeight: '700', fontSize: 15 }} numberOfLines={1}>{personName(person)}</Text><RestrictionBadge level={person.restriction_level} /></View>
      <Text style={[ui.muted, { fontSize: 12, marginTop: 3 }]}>{restrictionLevelLabel[person.restriction_level] || 'No restriction'}{person.verified ? '' : ' · Unverified account'}</Text>
      <TouchableOpacity accessibilityRole="button" onPress={onOpen} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}><Text style={{ color: C.green, fontWeight: '700' }}>Open account</Text></TouchableOpacity>
    </> : <Text style={[ui.muted, { marginTop: 4 }]}>The account is no longer available.</Text>}
  </View>
}

const SHEETS = {
  hide: { title: 'Hide initial response', label: 'Reason for hiding', placeholder: 'Why should this response be hidden?', submitLabel: 'Hide response', hint: 'The response is replaced with a placeholder for participants. The original is kept as moderation evidence and the requester is notified.' },
  restore: { title: 'Restore initial response', label: 'Reason for restoring', placeholder: 'Why can this response be shown again?', submitLabel: 'Restore response', hint: 'The original response returns for participants and the requester is notified.' },
}

export default function AdminRequest() {
  const { id } = useLocalSearchParams(); const router = useRouter(); const toast = useToast()
  const insets = useSafeAreaInsets()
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
    <ScrollView contentContainerStyle={[ui.content, { paddingTop: 0, paddingBottom: Math.max(insets.bottom, 32), flexGrow: 1 }]}>
      <PageHeader title={title} onBack={goBack} />
      {adminError && <Text style={ui.error}>{adminError}</Text>}
      {denied && <View style={[ui.card, { padding: 18 }]}><Text style={ui.heading}>Administrator access required</Text><Text style={[ui.muted, { lineHeight: 21, marginTop: 6 }]}>This account is not on the administrator list.</Text></View>}
      {loading && !payload && !denied ? <RequestDetailSkeleton /> : null}
      {!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" onPress={load} style={[ui.outline, { marginBottom: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>}
      {payload && claim && <>
        <View style={[ui.row, { gap: 6, flexWrap: 'wrap', marginBottom: 14 }]}><ClaimStatusBadge status={claim.status} /><HiddenResponseBadge hidden={hidden} /><ReportCountBadge count={(payload.cases || []).length} /></View>

        <View style={[ui.card, { padding: 15 }]}>
          <Text style={{ color: C.text, fontSize: 20, fontWeight: '700' }}>{post?.item || 'Item no longer available'}</Text>
          <View style={[ui.row, { gap: 6, flexWrap: 'wrap', marginTop: 8 }]}>{post ? <><ItemTypeBadge type={post.type} /><ItemStatusBadge status={post.status} /></> : null}</View>
          <Text style={[ui.muted, { marginTop: 8, lineHeight: 20 }]}>Request {claimStatusLabel[claim.status] || claim.status} · Created {new Date(claim.created_at).toLocaleString()}</Text>
          <Text style={[ui.muted, { marginTop: 4, lineHeight: 20 }]}>{claim.message_count} {claim.message_count === 1 ? 'message' : 'messages'}{claim.last_message_at ? ` · Last activity ${new Date(claim.last_message_at).toLocaleString()}` : ' · No messages yet'}</Text>
          {post && <TouchableOpacity accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/admin/items/[id]', params: { id: post.id } })} style={[ui.outline, { marginTop: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Open item</Text></TouchableOpacity>}
        </View>

        <Section title="Participants" subtitle="Both participants are shown with their current restriction level. Account emails stay in the Users module.">
          <Participant title="POSTER" person={payload.poster} onOpen={() => payload.poster && router.push({ pathname: '/(dashboard)/admin/users/[id]', params: { id: payload.poster.id } })} />
          <Participant title="REQUESTER" person={payload.requester} onOpen={() => payload.requester && router.push({ pathname: '/(dashboard)/admin/users/[id]', params: { id: payload.requester.id } })} />
        </Section>

        <Section title="Initial response" subtitle="Only the request's opening response is available here. Conversation messages stay private.">
          {hidden ? <View style={{ padding: 12, borderRadius: 10, backgroundColor: '#fdf3f1', borderWidth: 1, borderColor: '#e7c4bf' }}>
            <View style={[ui.row, { gap: 8, alignItems: 'flex-start' }]}><Ionicons name="eye-off-outline" size={19} color="#a63429" /><View style={{ flex: 1 }}><Text style={{ color: C.text, fontWeight: '700' }}>Hidden from participants</Text><Text style={[ui.muted, { lineHeight: 20, marginTop: 4 }]}>{claim.details_hidden_reason || 'No reason was recorded.'}</Text></View></View>
          </View> : <Text selectable style={{ color: C.text, lineHeight: 22 }}>{claim.details}</Text>}
          {hidden && <View style={{ marginTop: 12 }}><Text style={[ui.muted, { fontSize: 12, fontWeight: '700' }]}>ORIGINAL RESPONSE (ADMIN ONLY)</Text><Text selectable style={{ color: C.text, lineHeight: 22, marginTop: 6 }}>{claim.hidden_original_details || 'The original response is not available in the evidence log.'}</Text></View>}
          <TouchableOpacity accessibilityRole="button" onPress={() => { setSheetError(''); setSheet(hidden ? 'restore' : 'hide') }} style={[ui.button, { marginTop: 14, backgroundColor: hidden ? C.green : '#a63429' }]}><Text style={ui.buttonText}>{hidden ? 'Restore initial response' : 'Hide initial response'}</Text></TouchableOpacity>
        </Section>

        <Section title="Handover" subtitle="Verification secrets are never exposed here. Only the handover state is shown.">
          <Fact label="Handover code issued" value={payload.handover?.has_code ? 'Yes' : 'No'} />
          <Fact label="Code verified at" value={payload.handover?.verified_at ? new Date(payload.handover.verified_at).toLocaleString() : 'Not verified'} />
          <Fact label="Code expires at" value={payload.handover?.expires_at ? new Date(payload.handover.expires_at).toLocaleString() : 'No active code'} />
          <Fact label="Poster confirmed receipt" value={claim.poster_confirmed_at ? new Date(claim.poster_confirmed_at).toLocaleString() : 'Not yet'} />
          <Fact label="Requester confirmed receipt" value={claim.requester_confirmed_at ? new Date(claim.requester_confirmed_at).toLocaleString() : 'Not yet'} />
        </Section>

        <Section title="Privacy" subtitle="Administrators can review request metadata without reading the private conversation.">
          <Text style={[ui.muted, { lineHeight: 20 }]}>This screen shows the opening response, participant accounts, handover state, message count and last activity. It does not expose claim message bodies. Report-specific message content remains available only through the linked moderation case.</Text>
        </Section>

        {(payload.cases || []).length > 0 && <Section title="Related reports and cases">
          {payload.cases.map(item => <TouchableOpacity key={item.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/admin/case/[id]', params: { id: item.id } })} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, marginTop: 10 }}>
            <View style={[ui.row, { gap: 6, flexWrap: 'wrap', marginBottom: 6 }]}><CaseSourceBadge source={item.source_kind} /><CaseStatusBadge status={item.status} /></View>
            <Text style={{ color: C.text, fontWeight: '600' }} numberOfLines={1}>{item.reason || caseSourceLabel[item.source_kind] || 'Moderation case'}</Text>
            <Text style={[ui.muted, { fontSize: 12, marginTop: 3 }]}>Reported by {item.reporter_name || 'CVSU user'} · {new Date(item.created_at).toLocaleDateString()}</Text>
          </TouchableOpacity>)}
        </Section>}

        <Section title="Audit history" subtitle="Administrator actions on this request and its related cases.">
          {(payload.audit || []).length === 0 && <Text style={ui.muted}>No administrative actions yet.</Text>}
          {(payload.audit || []).map((entry, index) => <View key={`${entry.created_at}-${index}`} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 9, marginTop: 9 }}>
            <Text style={{ color: C.text, fontWeight: '600' }}>{auditActionLabel[entry.action] || entry.action}</Text>
            <Text style={[ui.muted, { fontSize: 12, marginTop: 3 }]}>{entry.actor_name} · {new Date(entry.created_at).toLocaleString()}</Text>
          </View>)}
          <TouchableOpacity accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/admin/audit', params: { entity_type: 'claim', entity_id: claim.id } })} style={[ui.outline, { marginTop: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>View full audit log</Text></TouchableOpacity>
        </Section>
      </>}
    </ScrollView>

    {!!sheet && SHEETS[sheet] && <AdminActionSheet visible onClose={() => { if (!actionBusy) setSheet('') }} title={SHEETS[sheet].title} label={SHEETS[sheet].label} placeholder={SHEETS[sheet].placeholder} submitLabel={SHEETS[sheet].submitLabel} hint={SHEETS[sheet].hint} busy={actionBusy} error={sheetError} onSubmit={submitSheet} />}
  </View>
}
