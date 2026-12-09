import { useCallback, useEffect, useState } from 'react'
import { Modal, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { KeyboardAvoidingView, KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { Avatar, PageHeader } from '../../../../components/AccountUI'
import { AdminRoleBadge, RestrictionBadge, VerificationBadge } from '../../../../components/admin/AdminBadges'
import AdminActionSheet from '../../../../components/admin/AdminActionSheet'
import FilterDateField from '../../../../components/FilterDateField'
import { C, ui } from '../../../../components/AppUI'
import { RequestDetailSkeleton } from '../../../../components/MotionUI'
import { useToast } from '../../../../components/Toast'
import { useIsAdmin } from '../../../../hooks/useIsAdmin'
import { useUser } from '../../../../hooks/useUser'
import {
  RESTRICTION_KINDS, auditActionLabel, caseSourceLabel, caseStatusLabel, personName,
  restrictionEndIso, restrictionKindLabel, restrictionLevelLabel,
} from '../../../../lib/admin'
import { imageUrl } from '../../../../lib/data'
import { errorMessage } from '../../../../lib/errors'
import { supabase } from '../../../../lib/supabase'

function Section({ title, subtitle, children }) {
  return <View style={[ui.card, { padding: 16, marginTop: 14 }]}>
    <Text style={ui.heading}>{title}</Text>
    {!!subtitle && <Text style={[ui.muted, { lineHeight: 20, marginTop: 4, marginBottom: 8 }]}>{subtitle}</Text>}
    {children}
  </View>
}

function Fact({ label, value }) {
  return <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 14, paddingVertical: 7 }}><Text style={[ui.muted, { flexShrink: 0 }]}>{label}</Text><Text style={{ color: C.text, fontWeight: '600', flex: 1, textAlign: 'right' }}>{value || '—'}</Text></View>
}

function ChoiceRow({ label, value, onChange, options }) {
  return <View style={{ marginBottom: 12 }}><Text style={[ui.muted, { fontSize: 12, fontWeight: '700', marginBottom: 6 }]}>{label}</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
    {options.map(option => { const selected = value === option.value; return <TouchableOpacity key={option.value} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => onChange(option.value)} style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: selected ? C.green : C.line, backgroundColor: selected ? C.green : C.card, justifyContent: 'center' }}><Text style={{ color: selected ? 'white' : C.text, fontWeight: '700', fontSize: 13 }}>{option.label}</Text></TouchableOpacity> }) }
  </View></View>
}

function ExpandToggle({ expanded, count, noun, onPress }) {
  return <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }} onPress={onPress} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', marginTop: 6 }}><Text style={{ color: C.green, fontWeight: '700' }}>{expanded ? 'Show fewer' : `Show all ${count} ${noun}`}</Text></TouchableOpacity>
}

const SHEETS = {
  restrict: { title: 'Restrict account', label: 'Reason for restriction', placeholder: 'Explain the restriction for the internal audit log.', submitLabel: 'Apply restriction' },
  revoke_session: { title: 'Sign out sessions', label: 'Reason for signing out', placeholder: 'Explain why the session must be signed out.', submitLabel: 'Sign out sessions' },
  lift: { title: 'Lift restriction', label: 'Reason for lifting', placeholder: 'Explain why this restriction is being lifted.', submitLabel: 'Lift restriction' },
}

export default function AdminUser() {
  const { id } = useLocalSearchParams(); const router = useRouter(); const toast = useToast()
  const { user } = useUser()
  const { isAdmin, loading: adminLoading } = useIsAdmin()
  const [payload, setPayload] = useState(null); const [loading, setLoading] = useState(true); const [error, setError] = useState('')
  const [avatar, setAvatar] = useState(null)
  const [confirm, setConfirm] = useState(''); const [actionBusy, setActionBusy] = useState(false)
  const [sessionTarget, setSessionTarget] = useState(null); const [sheet, setSheet] = useState(''); const [sheetError, setSheetError] = useState(''); const [restrictionKind, setRestrictionKind] = useState('warning'); const [restrictionEnd, setRestrictionEnd] = useState({ date: '', time: '' }); const [liftTarget, setLiftTarget] = useState(null)
  const [expanded, setExpanded] = useState({ restrictions: false, posts: false, reports: false, audit: false })

  const load = useCallback(async () => {
    if (!isAdmin || !id) return
    setLoading(true); setError('')
    try {
      const { data, error: err } = await supabase.rpc('admin_get_user', { p_user_id: id })
      if (err) throw err
      setPayload(data)
    } catch (e) { setError(errorMessage(e, 'Could not load this account. Please try again.')) }
    finally { setLoading(false) }
  }, [isAdmin, id])
  useFocusEffect(useCallback(() => { if (!adminLoading && isAdmin) load(); }, [adminLoading, isAdmin, load]))

  useEffect(() => {
    let active = true
    setAvatar(null)
    if (payload?.profile?.avatar_path) imageUrl('avatars', payload.profile.avatar_path).then(url => { if (active) setAvatar(url) })
    return () => { active = false }
  }, [payload?.profile?.avatar_path])

  const runRoleAction = async kind => {
    setActionBusy(true)
    try {
      const { error: err } = await supabase.rpc(kind === 'grant' ? 'admin_grant_role' : 'admin_revoke_role', { p_user_id: id })
      if (err) throw err
      toast(kind === 'grant' ? 'Administrator access granted.' : 'Administrator access revoked.')
      setConfirm(''); await load()
    } catch (e) { toast(errorMessage(e, 'Could not update administrator access.'), 'error') }
    finally { setActionBusy(false) }
  }

  const runSheet = async (text, valid) => {
    if (!valid) { setSheetError('Enter at least 5 characters.'); return }
    setActionBusy(true); setSheetError('')
    try {
      const endsAt = sheet === 'restrict' && restrictionKind === 'limited' ? restrictionEndIso(restrictionEnd) : null
      const { error: err } = sheet === 'revoke_session'
        ? await supabase.rpc('admin_revoke_sessions', { p_user_id: id, p_session_id: sessionTarget, p_reason: text })
        : sheet === 'restrict'
        ? await supabase.rpc('admin_restrict_account', { p_user_id: id, p_kind: restrictionKind, p_reason: text, p_ends_at: endsAt })
        : await supabase.rpc('admin_lift_restriction', { p_restriction_id: liftTarget?.id, p_reason: text })
      if (err) throw err
      toast(sheet === 'revoke_session' ? 'Sessions signed out.' : sheet === 'restrict' ? 'Account restricted.' : 'Restriction lifted.')
      setSheet(''); setLiftTarget(null); setRestrictionEnd({ date: '', time: '' }); await load()
    } catch (e) { setSheetError(errorMessage(e, 'Could not update the restriction.')) }
    finally { setActionBusy(false) }
  }

  const goBack = () => router.canGoBack() ? router.back() : router.replace('/(dashboard)/admin/users')
  const denied = !adminLoading && !isAdmin
  const profile = payload?.profile
  const admin = payload?.admin
  const restrictions = payload?.restrictions || []
  const activeRestrictions = restrictions.filter(item => !item.revoked_at && (!item.ends_at || new Date(item.ends_at) > new Date()))
  const toggle = key => setExpanded(value => ({ ...value, [key]: !value[key] }))
  const visibleRestrictions = expanded.restrictions ? restrictions : restrictions.slice(0, 3)
  const recentPosts = payload?.recent_posts || []
  const visiblePosts = expanded.posts ? recentPosts : recentPosts.slice(0, 3)
  const recentReports = payload?.recent_reports || []
  const visibleReports = expanded.reports ? recentReports : recentReports.slice(0, 3)
  const audit = payload?.audit || []
  const visibleAudit = expanded.audit ? audit : audit.slice(0, 5)

  return <KeyboardAvoidingView style={ui.page} behavior="padding" automaticOffset>
    <KeyboardAwareScrollView keyboardShouldPersistTaps="handled" bottomOffset={16} contentContainerStyle={[ui.content, { paddingTop: 0, paddingBottom: 32, flexGrow: 1 }]}>
      <PageHeader title="Account" onBack={goBack} />
      {denied ? <View style={[ui.card, { padding: 18 }]}><Text style={ui.heading}>Administrator access required</Text><Text style={[ui.muted, { lineHeight: 21, marginTop: 6 }]}>This account is not on the administrator list.</Text></View>
        : loading ? <RequestDetailSkeleton />
        : error ? <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" style={ui.outline} onPress={load}><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>
        : payload ? <>
          <View style={[ui.card, { padding: 16, flexDirection: 'row', gap: 14, alignItems: 'center' }]}>
            <Avatar uri={avatar} size={64} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.text, fontSize: 20, fontWeight: '700' }} numberOfLines={2}>{personName(profile)}</Text>
              <Text style={[ui.muted, { marginTop: 2 }]} numberOfLines={1}>{payload.account?.email || 'No email on file'}</Text>
              <View style={[ui.row, { gap: 6, flexWrap: 'wrap', marginTop: 8 }]}>
                <AdminRoleBadge admin={admin?.active} />
                <RestrictionBadge level={payload.restriction_level} />
                <VerificationBadge verified={payload.verified} />
              </View>
            </View>
          </View>

          <Section title="Account" subtitle="Verification comes from the confirmed CVSU email address.">
            <Fact label="CVSU email verified" value={payload.verified ? 'Yes' : 'No'} />
            <Fact label="Email confirmed" value={payload.account?.email_confirmed_at ? new Date(payload.account.email_confirmed_at).toLocaleString() : 'Not confirmed'} />
            <Fact label="Joined" value={profile?.created_at ? new Date(profile.created_at).toLocaleDateString() : '—'} />
            <Fact label="Active sessions" value={String(payload.counts?.sessions ?? 0)} />
            <Fact label="Posts" value={`${payload.counts?.posts ?? 0} (${payload.counts?.hidden_posts ?? 0} hidden)`} />
            <Fact label="Requests sent / received" value={`${payload.counts?.requests_sent ?? 0} / ${payload.counts?.requests_received ?? 0}`} />
            <Fact label="Reports submitted / received" value={`${payload.counts?.reports_submitted ?? 0} / ${payload.counts?.reports_received ?? 0}`} />
          </Section>

          <Section title="Administrator access" subtitle="Administrators can moderate reports, restrict accounts and manage other administrators.">
            {admin?.active ? <>
              <Text style={[ui.muted, { lineHeight: 20 }]}>Granted {admin.granted_at ? new Date(admin.granted_at).toLocaleDateString() : 'previously'}{admin.granted_by_name ? ` by ${admin.granted_by_name}` : ''}.</Text>
              <Text style={{ color: C.green, fontWeight: '700', marginTop: 8 }}>This account is an administrator.</Text>
              {profile?.id === user?.id
                ? <Text style={[ui.muted, { lineHeight: 20, marginTop: 8 }]}>This is your account. Ask another administrator to change your access.</Text>
                : <TouchableOpacity accessibilityRole="button" disabled={actionBusy} onPress={() => setConfirm('revoke')} style={[ui.outline, { marginTop: 12 }]}><Text style={{ color: '#a63429', fontWeight: '700' }}>Revoke administrator access</Text></TouchableOpacity>}
            </> : <>
              <Text style={[ui.muted, { lineHeight: 20 }]}>This is a regular CVSU account. Only a confirmed @cvsu.edu.ph account can become an administrator.</Text>
              <TouchableOpacity accessibilityRole="button" disabled={actionBusy} onPress={() => setConfirm('grant')} style={[ui.button, { marginTop: 12 }]}><Text style={ui.buttonText}>Grant administrator access</Text></TouchableOpacity>
            </>}
          </Section>

          <Section title="Restrictions" subtitle={`Current level: ${restrictionLevelLabel[payload.restriction_level] || 'No restriction'} · Warnings (90d): ${restrictions.filter(r => r.kind === 'warning' && !r.revoked_at && new Date(r.created_at) >= new Date(Date.now() - 90 * 86400000)).length} / 10.`}>
            {activeRestrictions.length === 0 && <Text style={[ui.muted, { lineHeight: 20 }]}>No active restrictions.</Text>}
            {visibleRestrictions.map(item => {
              const active = !item.revoked_at && (!item.ends_at || new Date(item.ends_at) > new Date())
              return <View key={item.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, marginTop: 10 }}>
                <View style={[ui.row, { justifyContent: 'space-between', gap: 8 }]}><Text style={{ color: C.text, fontWeight: '700' }}>{restrictionKindLabel[item.kind] || item.kind}</Text><Text style={[ui.muted, { fontSize: 12 }]}>{item.revoked_at ? 'Lifted' : active ? 'Active' : 'Expired'}</Text></View>
                <Text style={[ui.muted, { lineHeight: 20, marginTop: 4 }]}>{item.reason}</Text>
                <Text style={[ui.muted, { fontSize: 12, marginTop: 4 }]}>{new Date(item.created_at).toLocaleString()}{item.ends_at ? ` · Ends ${new Date(item.ends_at).toLocaleString()}` : ''}</Text>
                {active && item.kind !== 'warning' && <TouchableOpacity accessibilityRole="button" onPress={() => { setLiftTarget(item); setSheetError(''); setSheet('lift') }} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}><Text style={{ color: C.green, fontWeight: '700' }}>Lift restriction</Text></TouchableOpacity>}
              </View>
            })}
            {restrictions.length > 3 && <ExpandToggle expanded={expanded.restrictions} count={restrictions.length} noun="restrictions" onPress={() => toggle('restrictions')} />}
            {profile?.id === user?.id
              ? <Text style={[ui.muted, { lineHeight: 20, marginTop: 10 }]}>You cannot restrict your own account.</Text>
              : <TouchableOpacity accessibilityRole="button" onPress={() => { setSheetError(''); setRestrictionKind('warning'); setRestrictionEnd({ date: '', time: '' }); setSheet('restrict') }} style={[ui.outline, { marginTop: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Restrict account</Text></TouchableOpacity>}
          </Section>

          {recentPosts.length > 0 && <Section title="Recent posts">
            {visiblePosts.map(item => <TouchableOpacity key={item.id} accessibilityRole={item.hidden_at ? undefined : 'button'} accessibilityState={{ disabled: !!item.hidden_at }} disabled={!!item.hidden_at} onPress={() => { if (!item.hidden_at) router.push({ pathname: '/(dashboard)/post/[id]', params: { id: item.id } }) }} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, marginTop: 10 }}>
              <View style={[ui.row, { justifyContent: 'space-between', gap: 8 }]}><Text style={{ color: C.text, fontWeight: '600', flex: 1 }} numberOfLines={1}>{item.item}</Text><Text style={{ color: item.hidden_at ? '#a63429' : C.green, fontSize: 12, fontWeight: '700' }}>{item.hidden_at ? 'Hidden' : item.status}</Text></View>
              <Text style={[ui.muted, { fontSize: 12, marginTop: 3 }]}>{item.type === 'lost' ? 'Lost' : 'Found'} · {new Date(item.created_at).toLocaleDateString()}{item.hidden_at ? ' · Hidden from normal views' : ''}</Text>
            </TouchableOpacity>)}
            {recentPosts.length > 3 && <ExpandToggle expanded={expanded.posts} count={recentPosts.length} noun="posts" onPress={() => toggle('posts')} />}
          </Section>}

          {recentReports.length > 0 && <Section title="Recent reports" subtitle="Reports submitted by or about this account.">
            {visibleReports.map(item => <TouchableOpacity key={item.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/admin/case/[id]', params: { id: item.id } })} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, marginTop: 10 }}>
              <View style={[ui.row, { justifyContent: 'space-between', gap: 8 }]}><Text style={{ color: C.text, fontWeight: '600', flex: 1 }} numberOfLines={1}>{item.subject || caseSourceLabel[item.source_kind] || 'Moderation case'}</Text><Text style={{ color: C.green, fontSize: 12, fontWeight: '700' }}>{caseStatusLabel[item.status] || item.status}</Text></View>
              <Text style={[ui.muted, { fontSize: 12, marginTop: 3 }]}>{item.role === 'reported' ? 'Reported account' : 'Reporter'} · {new Date(item.created_at).toLocaleDateString()}</Text>
            </TouchableOpacity>)}
            {recentReports.length > 3 && <ExpandToggle expanded={expanded.reports} count={recentReports.length} noun="reports" onPress={() => toggle('reports')} />}
          </Section>}

          {(payload.sessions || []).length > 0 && <Section title="Recent sessions" subtitle="Sessions may retain access until their access tokens expire.">
            {payload.sessions.map(item => <View key={item.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, marginTop: 10 }}>
              <Text style={{ color: C.text, fontWeight: '600' }} numberOfLines={1}>{item.user_agent || 'Unknown device'}</Text>
              <Text style={[ui.muted, { fontSize: 12, marginTop: 3 }]}>Updated {item.updated_at ? new Date(item.updated_at).toLocaleString() : 'unknown'}{item.not_after ? ` · Expires ${new Date(item.not_after).toLocaleDateString()}` : ''}</Text>
              {user?.id !== id && <TouchableOpacity accessibilityRole="button" onPress={() => { setSessionTarget(item.id); setSheetError(''); setSheet('revoke_session') }} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}><Text style={{ color: C.green, fontWeight: '700' }}>Sign out session</Text></TouchableOpacity>}
            </View>)}
            {user?.id !== id && <TouchableOpacity accessibilityRole="button" style={[ui.outline, { marginTop: 12 }]} onPress={() => { setSessionTarget(null); setSheetError(''); setSheet('revoke_session') }}><Text style={{ color: C.green, fontWeight: '700' }}>Sign out all sessions</Text></TouchableOpacity>}
          </Section>}

          <Section title="Audit history" subtitle="Administrator actions on this account and its cases.">
            {audit.length === 0 && <Text style={ui.muted}>No administrative actions yet.</Text>}
            {visibleAudit.map((entry, index) => <View key={`${entry.created_at}-${index}`} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 9, marginTop: 9 }}>
              <Text style={{ color: C.text, fontWeight: '600' }}>{auditActionLabel[entry.action] || entry.action}</Text>
              <Text style={[ui.muted, { fontSize: 12, marginTop: 3 }]}>{entry.actor_name} · {new Date(entry.created_at).toLocaleString()}</Text>
            </View>)}
            {audit.length > 5 && <ExpandToggle expanded={expanded.audit} count={audit.length} noun="audit entries" onPress={() => toggle('audit')} />}
            <TouchableOpacity accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/admin/audit', params: { entity_type: 'profile', entity_id: profile?.id || id } })} style={[ui.outline, { marginTop: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>View all account actions</Text></TouchableOpacity>
          </Section>
        </> : null}
    </KeyboardAwareScrollView>

    <Modal transparent visible={!!confirm} animationType="fade" onRequestClose={() => !actionBusy && setConfirm('')}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#0008' }}>
        <View style={[ui.card, { padding: 20 }]}>
          <Text style={ui.heading}>{confirm === 'grant' ? 'Grant administrator access?' : 'Revoke administrator access?'}</Text>
          <Text style={[ui.muted, { marginVertical: 14, lineHeight: 21 }]}>{confirm === 'grant'
            ? `${personName(profile)} will be able to review reports, restrict accounts and manage administrators.`
            : `${personName(profile)} will lose administrator access immediately. At least one administrator must remain.`}</Text>
          <TouchableOpacity accessibilityRole="button" disabled={actionBusy} onPress={() => runRoleAction(confirm)} style={ui.button}><Text style={ui.buttonText}>{actionBusy ? 'Saving...' : confirm === 'grant' ? 'Grant access' : 'Revoke access'}</Text></TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" disabled={actionBusy} onPress={() => setConfirm('')} style={[ui.outline, { marginTop: 10 }]}><Text>Cancel</Text></TouchableOpacity>
        </View>
      </View>
    </Modal>

    {!!sheet && SHEETS[sheet] && <AdminActionSheet visible onClose={() => { if (!actionBusy) { setSheet(''); setLiftTarget(null); setRestrictionEnd({ date: '', time: '' }) } }} title={SHEETS[sheet].title} label={SHEETS[sheet].label} placeholder={SHEETS[sheet].placeholder} submitLabel={SHEETS[sheet].submitLabel} busy={actionBusy} error={sheetError} onSubmit={runSheet} hint={sheet === 'revoke_session' ? 'Existing access tokens may remain valid until they expire. The user can sign in again unless their account is restricted.' : sheet === 'restrict' ? 'Warnings notify the account and cannot be lifted. Within 90 days: 2nd warning = 30m ban, 3rd = 1d ban, 4th–9th = 3d ban, 10th+ = permanent ban (admin must lift). Limited accounts can browse but cannot create requests, messages or reports. Leave the end date blank for no automatic expiry.' : undefined}>
      {sheet === 'restrict' && <>
        <ChoiceRow label="RESTRICTION TYPE" value={restrictionKind} onChange={setRestrictionKind} options={RESTRICTION_KINDS.map(value => ({ value, label: restrictionKindLabel[value] }))} />
        {restrictionKind === 'limited' && <FilterDateField label="End date (optional)" date={restrictionEnd.date} time={restrictionEnd.time} onChange={setRestrictionEnd} />}
      </>}
    </AdminActionSheet>}
  </KeyboardAvoidingView>
}
