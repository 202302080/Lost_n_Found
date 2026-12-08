import { useCallback, useEffect, useRef, useState } from 'react'
import { Image, ScrollView, Text, TouchableOpacity, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { PageHeader } from '../../../../components/AccountUI'
import {
  CaseSourceBadge, CaseStatusBadge, ClaimStatusBadge, HiddenBadge, HiddenResponseBadge,
  ItemStatusBadge, ItemTypeBadge, ReportCountBadge, RestrictionBadge,
} from '../../../../components/admin/AdminBadges'
import AdminActionSheet from '../../../../components/admin/AdminActionSheet'
import PhotoPreview from '../../../../components/PhotoPreview'
import { C, ui } from '../../../../components/AppUI'
import { RequestDetailSkeleton } from '../../../../components/MotionUI'
import { useToast } from '../../../../components/Toast'
import { useIsAdmin } from '../../../../hooks/useIsAdmin'
import {
  auditActionLabel, caseSourceLabel, itemStatusLabel, itemTypeLabel, personName,
  restrictionLevelLabel,
} from '../../../../lib/admin'
import { imageUrl } from '../../../../lib/data'
import { errorMessage } from '../../../../lib/errors'
import { supabase } from '../../../../lib/supabase'

function Section({ title, subtitle, children }) {
  return <View style={{ marginBottom: 16 }}><Text accessibilityRole="header" style={[ui.heading, { fontSize: 17, marginBottom: 8 }]}>{title}</Text>{!!subtitle && <Text style={[ui.muted, { lineHeight: 20, marginBottom: 10 }]}>{subtitle}</Text>}<View style={[ui.card, { padding: 15, marginBottom: 0 }]}>{children}</View></View>
}

function Fact({ label, value }) {
  return <View style={{ marginTop: 8 }}><Text style={[ui.muted, { fontSize: 12 }]}>{label}</Text><Text selectable style={{ color: C.text, fontSize: 15, fontWeight: '600', marginTop: 2 }}>{value || 'Not available'}</Text></View>
}

const SHEETS = {
  hide: { title: 'Hide item', label: 'Reason for hiding', placeholder: 'Why should this item be hidden?', submitLabel: 'Hide item', hint: 'The item leaves normal views. Its owner and existing request participants can still see it, and the original is kept as moderation evidence.' },
  restore: { title: 'Restore item', label: 'Reason for restoring', placeholder: 'Why can this item be shown again?', submitLabel: 'Restore item', hint: 'The item returns to normal views and its owner is notified.' },
}

export default function AdminItem() {
  const { id } = useLocalSearchParams(); const router = useRouter(); const toast = useToast()
  const insets = useSafeAreaInsets()
  const { isAdmin, loading: adminLoading, error: adminError } = useIsAdmin()
  const [payload, setPayload] = useState(null); const [loading, setLoading] = useState(true); const [error, setError] = useState('')
  const [contacts, setContacts] = useState(null); const [contactError, setContactError] = useState('')
  const [photos, setPhotos] = useState([]); const [photoIndex, setPhotoIndex] = useState(null)
  const [sheet, setSheet] = useState(''); const [sheetError, setSheetError] = useState(''); const [actionBusy, setActionBusy] = useState(false)
  const revision = useRef(0)

  const load = useCallback(async () => {
    if (!isAdmin || typeof id !== 'string') return
    const request = ++revision.current
    setLoading(true); setError('')
    try {
      const { data, error: err } = await supabase.rpc('admin_get_item', { p_post_id: id })
      if (err) throw err
      if (request !== revision.current) return
      setPayload(data); setContacts(null); setContactError('')
    } catch (e) { if (request === revision.current) setError(errorMessage(e, 'Could not load this item. Please try again.')) }
    finally { if (request === revision.current) setLoading(false) }
  }, [id, isAdmin])
  useFocusEffect(useCallback(() => {
    if (!adminLoading && isAdmin) load()
    return () => { revision.current++ }
  }, [adminLoading, isAdmin, load]))

  useEffect(() => {
    let active = true
    setPhotos([])
    const paths = payload?.post?.image_paths || []
    if (!paths.length) return () => { active = false }
    Promise.all(paths.map(path => imageUrl('post-images', path))).then(urls => {
      if (active) setPhotos(urls.filter(Boolean))
    })
    return () => { active = false }
  }, [payload?.post?.image_paths])

  const goBack = () => router.canGoBack() ? router.back() : router.replace('/(dashboard)/admin/items')
  const denied = !adminLoading && !isAdmin
  const post = payload?.post
  const owner = payload?.owner
  const hidden = !!post?.hidden_at

  async function loadContacts() {
    if (!post) return
    setContactError('')
    try {
      const { data, error: err } = await supabase.rpc('admin_get_item_contact', { p_post_id: post.id })
      if (err) throw err
      setContacts(Array.isArray(data) ? data[0] : data)
    } catch (e) { setContactError(errorMessage(e, 'Could not load contact details.')) }
  }

  async function submitSheet(text, valid) {
    if (actionBusy || !post) return
    if (!valid) { setSheetError('Enter at least 5 characters.'); return }
    setActionBusy(true); setSheetError('')
    try {
      const { error: err } = sheet === 'hide'
        ? await supabase.rpc('admin_hide_item', { p_post_id: post.id, p_reason: text })
        : await supabase.rpc('admin_restore_item', { p_post_id: post.id, p_reason: text })
      if (err) throw err
      setSheet(''); toast(sheet === 'hide' ? 'Item hidden.' : 'Item restored.')
      await load()
    } catch (e) { setSheetError(errorMessage(e, 'Could not update this item.')) }
    finally { setActionBusy(false) }
  }

  const title = loading && !payload ? 'Item details' : (post?.item || 'Item details')

  return <View style={ui.page}>
    <ScrollView contentContainerStyle={[ui.content, { paddingTop: 0, paddingBottom: Math.max(insets.bottom, 32), flexGrow: 1 }]}>
      <PageHeader title={title} onBack={goBack} />
      {adminError && <Text style={ui.error}>{adminError}</Text>}
      {denied && <View style={[ui.card, { padding: 18 }]}><Text style={ui.heading}>Administrator access required</Text><Text style={[ui.muted, { lineHeight: 21, marginTop: 6 }]}>This account is not on the administrator list.</Text></View>}
      {loading && !payload && !denied ? <RequestDetailSkeleton /> : null}
      {!!error && <View><Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text><TouchableOpacity accessibilityRole="button" onPress={load} style={[ui.outline, { marginBottom: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Try again</Text></TouchableOpacity></View>}
      {payload && post && <>
        <View style={[ui.row, { gap: 6, flexWrap: 'wrap', marginBottom: 14 }]}><ItemTypeBadge type={post.type} /><ItemStatusBadge status={post.status} /><HiddenBadge hidden={hidden} /><ReportCountBadge count={payload.counts?.reports} /></View>

        {hidden && <View style={[ui.card, { padding: 15, marginBottom: 16, borderColor: '#e7c4bf', backgroundColor: '#fdf3f1' }]}>
          <View style={[ui.row, { gap: 10, alignItems: 'flex-start' }]}><Ionicons name="eye-off-outline" size={22} color="#a63429" /><View style={{ flex: 1 }}><Text style={{ color: C.text, fontWeight: '700' }}>Hidden from normal views</Text><Text style={[ui.muted, { lineHeight: 20, marginTop: 4 }]}>{post.hidden_reason || 'No reason was recorded.'}</Text></View></View>
        </View>}

        <View style={[ui.card, { padding: 15 }]}>
          <Text style={{ color: C.text, fontSize: 20, fontWeight: '700' }}>{post.item}</Text>
          <Text style={[ui.muted, { marginTop: 6, lineHeight: 20 }]}>{itemTypeLabel[post.type] || post.type} · {itemStatusLabel[post.status] || post.status} · {new Date(post.created_at).toLocaleString()}</Text>
          <Text style={{ color: C.text, lineHeight: 22, marginTop: 12 }}>{post.description}</Text>
          {!!post.location && <Fact label="Reported location" value={post.location} />}
          {post.latitude != null && post.longitude != null && <Fact label="Coordinates" value={`${post.latitude}, ${post.longitude}`} />}
        </View>

        {photos.length > 0 && <Section title="Photos" subtitle="Tap a photo to open the full preview.">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {photos.map((uri, index) => <TouchableOpacity key={`${uri}-${index}`} accessibilityRole="button" accessibilityLabel={`Open photo ${index + 1} of ${photos.length}`} onPress={() => setPhotoIndex(index)} style={{ borderRadius: 12, overflow: 'hidden', backgroundColor: C.group }}><Image source={{ uri }} resizeMode="cover" style={{ width: 132, height: 100 }} /></TouchableOpacity>)}
          </ScrollView>
        </Section>}

        <Section title="Owner" subtitle="Only the owner can edit the item. Open the account for roles, restrictions and sessions.">
          {owner ? <>
            <Text style={{ color: C.text, fontWeight: '700', fontSize: 16 }}>{personName(owner)}</Text>
            <View style={[ui.row, { gap: 6, flexWrap: 'wrap', marginTop: 8 }]}><RestrictionBadge level={owner.restriction_level} />{owner.verified ? null : <Text style={[ui.muted, { fontSize: 12 }]}>Unverified account</Text>}</View>
            <Text style={[ui.muted, { fontSize: 12, marginTop: 8 }]}>Restriction: {restrictionLevelLabel[owner.restriction_level] || 'No restriction'}</Text>
            <TouchableOpacity accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/admin/users/[id]', params: { id: owner.id } })} style={[ui.outline, { marginTop: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Open account</Text></TouchableOpacity>
          </> : <Text style={ui.muted}>The owner account is no longer available.</Text>}
        </Section>

        <Section title="Moderation" subtitle="Hide or restore the item. Every action uses evidence, notifies the owner and is audited.">
          <Text style={[ui.muted, { lineHeight: 20 }]}>{hidden ? 'The item is hidden from members. Restore it when the concern is resolved.' : 'The item is visible to members. Hide it if it breaks the community rules.'}</Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => { setSheetError(''); setSheet(hidden ? 'restore' : 'hide') }} style={[ui.button, { marginTop: 12, backgroundColor: hidden ? C.green : '#a63429' }]}><Text style={ui.buttonText}>{hidden ? 'Restore item' : 'Hide item'}</Text></TouchableOpacity>
        </Section>

        <Section title="Contact details" subtitle="Opening contact details is recorded in the audit log.">
          {!contacts ? <>
            <Text style={[ui.muted, { lineHeight: 20 }]}>View the item contact, Messenger account and owner email. These details are not part of the normal item view.</Text>
            {!!contactError && <Text style={[ui.error, { marginTop: 8 }]}>{contactError}</Text>}
            <TouchableOpacity accessibilityRole="button" onPress={loadContacts} style={[ui.outline, { marginTop: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Show contact details</Text></TouchableOpacity>
          </> : <>
            <Fact label="Item contact" value={contacts.post_contact} />
            <Fact label="Item Messenger" value={contacts.post_messenger} />
            <Fact label="Owner email" value={contacts.owner_email} />
          </>}
        </Section>

        <Section title="Requests" subtitle={`${payload.counts?.requests ?? 0} request${payload.counts?.requests === 1 ? '' : 's'}. Initial responses are visible; conversation messages are not.`}>
          {(payload.requests || []).length === 0 && <Text style={ui.muted}>No requests for this item yet.</Text>}
          {(payload.requests || []).map(item => <TouchableOpacity key={item.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/admin/requests/[id]', params: { id: item.id } })} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, marginTop: 10 }}>
            <View style={[ui.row, { gap: 6, flexWrap: 'wrap', marginBottom: 6 }]}><ClaimStatusBadge status={item.status} /><HiddenResponseBadge hidden={!!item.details_hidden_at} /><ReportCountBadge count={item.report_count} /></View>
            <Text style={{ color: C.text, fontWeight: '700' }} numberOfLines={1}>{item.requester_name}</Text>
            <Text style={[ui.muted, { fontSize: 12, marginTop: 3 }]}>{new Date(item.created_at).toLocaleDateString()} · {item.message_count} {item.message_count === 1 ? 'message' : 'messages'}</Text>
          </TouchableOpacity>)}
        </Section>

        {(payload.cases || []).length > 0 && <Section title="Related reports and cases">
          {payload.cases.map(item => <TouchableOpacity key={item.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/admin/case/[id]', params: { id: item.id } })} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, marginTop: 10 }}>
            <View style={[ui.row, { gap: 6, flexWrap: 'wrap', marginBottom: 6 }]}><CaseSourceBadge source={item.source_kind} /><CaseStatusBadge status={item.status} /></View>
            <Text style={{ color: C.text, fontWeight: '600' }} numberOfLines={1}>{item.reason || caseSourceLabel[item.source_kind] || 'Moderation case'}</Text>
            <Text style={[ui.muted, { fontSize: 12, marginTop: 3 }]}>Reported by {item.reporter_name || 'CVSU user'} · {new Date(item.created_at).toLocaleDateString()}</Text>
          </TouchableOpacity>)}
        </Section>}

        <Section title="Audit history" subtitle="Administrator actions on this item and its related cases.">
          {(payload.audit || []).length === 0 && <Text style={ui.muted}>No administrative actions yet.</Text>}
          {(payload.audit || []).map((entry, index) => <View key={`${entry.created_at}-${index}`} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 9, marginTop: 9 }}>
            <Text style={{ color: C.text, fontWeight: '600' }}>{auditActionLabel[entry.action] || entry.action}</Text>
            <Text style={[ui.muted, { fontSize: 12, marginTop: 3 }]}>{entry.actor_name} · {new Date(entry.created_at).toLocaleString()}</Text>
          </View>)}
          <TouchableOpacity accessibilityRole="button" onPress={() => router.push({ pathname: '/(dashboard)/admin/audit', params: { entity_type: 'post', entity_id: post.id } })} style={[ui.outline, { marginTop: 12 }]}><Text style={{ color: C.green, fontWeight: '700' }}>View full audit log</Text></TouchableOpacity>
        </Section>
      </>}
    </ScrollView>

    <PhotoPreview photos={photos} index={photoIndex} onClose={() => setPhotoIndex(null)} />

    {!!sheet && SHEETS[sheet] && <AdminActionSheet visible onClose={() => { if (!actionBusy) setSheet('') }} title={SHEETS[sheet].title} label={SHEETS[sheet].label} placeholder={SHEETS[sheet].placeholder} submitLabel={SHEETS[sheet].submitLabel} hint={SHEETS[sheet].hint} busy={actionBusy} error={sheetError} onSubmit={submitSheet} />}
  </View>
}
