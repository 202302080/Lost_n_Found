import { footerBottomPadding } from '../../../lib/safeArea'
import { DetailSkeleton, MotionPressable } from '../../../components/MotionUI'
import { errorMessage } from '../../../lib/errors'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Image, Modal, ScrollView, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { Badge, C, ui } from '../../../components/AppUI'
import { Avatar } from '../../../components/AccountUI'
import { useToast, useToastModal } from '../../../components/Toast'
import ReportedLocationSheet from '../../../components/ReportedLocationSheet'
import MapPreview from '../../../components/MapPreview'
import PhotoPreview from '../../../components/PhotoPreview'
import KeyboardDialog from '../../../components/KeyboardDialog'
import { getPost, deletePost } from '../../../lib/data'
import { supabase } from '../../../lib/supabase'
import { useUser } from '../../../hooks/useUser'
import { useTabletLayout } from '../../../lib/tabletLayout'

export default function Details() {
  const { width, height, fontScale } = useWindowDimensions(); const compactActions = width < 350 || fontScale > 1.25
  // Tablets: a wider column with a bigger photo; landscape puts photos beside
  // the details. Phones keep the original sizes below.
  const L = useTabletLayout({ maxWidth: width >= 1000 && width > height ? 1180 : 868 })
  const photoWidth = L.wide ? Math.floor((L.contentWidth - 28) * 0.55) : L.tablet ? L.contentWidth : Math.min(width - 32, 588)
  const photoHeight = L.wide ? Math.max(260, Math.min(Math.round(photoWidth * 0.8), height - 300)) : L.tablet ? Math.round(photoWidth * 0.62) : Math.min(260, Math.max(190, width * 0.58))
  const { id } = useLocalSearchParams(); const router = useRouter(); const insets = useSafeAreaInsets(); const { user, notifyPostsChanged } = useUser(); const toast = useToast()
  const [retry, setRetry] = useState(0); const [post, setPost] = useState(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [mapOpen, setMapOpen] = useState(false); const [previewIndex, setPreviewIndex] = useState(null); const [photoIndex, setPhotoIndex] = useState(0); const [contactOpen, setContactOpen] = useState(false); const [reportOpen, setReportOpen] = useState(false); const [claimOpen, setClaimOpen] = useState(false); const [claimDetails, setClaimDetails] = useState(''); const [deleteOpen, setDeleteOpen] = useState(false); const [reason, setReason] = useState('')
  const [requestState, setRequestState] = useState(null); const [requestStateError, setRequestStateError] = useState(false)
  const requestStateRevision = useRef(0)
  const loadRequestState = useCallback(async () => {
    const revision = ++requestStateRevision.current
    setRequestState(null); setRequestStateError(false)
    try {
      const { data, error: err } = await supabase.rpc('get_post_request_state', { p_post_id: id }).maybeSingle()
      if (err || !data) throw err || new Error('Request state unavailable')
      if (revision === requestStateRevision.current) setRequestState(data)
      return data
    } catch (err) {
      if (revision === requestStateRevision.current) setRequestStateError(true)
      return null
    }
  }, [id])
  useFocusEffect(useCallback(() => { if (id && user?.id) loadRequestState(); return () => { requestStateRevision.current += 1 } }, [id, user?.id, loadRequestState]))
  useToastModal(claimOpen || reportOpen || contactOpen)
  useEffect(() => { let active = true; setPost(null); setPhotoIndex(0); setError(''); getPost(id).then(p => { if (active) setPost(p) }).catch(e => { if (active) setError(errorMessage(e, e.message === 'This post is unavailable or has been removed.' ? e.message : 'Could not load this post. Please try again.')) }); return () => { active = false } }, [id, retry])
  // Tablets size each photo to its own proportions (no crop, no filler bands),
  // capped so a tall photo still fits on screen. Width/height ratio per photo index.
  const [photoAspects, setPhotoAspects] = useState({})
  const [photoFailed, setPhotoFailed] = useState({})
  const photoUrlsKey = (post?.imageUrls || []).join('|')
  useEffect(() => {
    setPhotoAspects({}); setPhotoFailed({})
    if (!L.tablet || !post?.imageUrls?.length) return
    let active = true
    post.imageUrls.forEach((uri, index) => { if (uri) Image.getSize(uri, (w, h) => { if (active && w && h) setPhotoAspects(previous => ({ ...previous, [index]: w / h })) }, () => { if (active) setPhotoFailed(previous => ({ ...previous, [index]: true })) }) })
    return () => { active = false }
  }, [photoUrlsKey, L.tablet])
  const maxPhotoHeight = L.wide ? Math.max(260, height - 260) : Math.max(260, Math.round(height * 0.6))
  // In landscape the photo column shrinks to the widest photo, so a tall photo
  // doesn't leave a gap before the details column.
  const fallbackAspect = L.wide ? 3 / 4 : 4 / 3
  const knownAspects = Object.values(photoAspects)
  const pageWidth = L.wide ? Math.round(Math.max(280, ...(knownAspects.length ? knownAspects : [fallbackAspect]).map(a => Math.min(photoWidth, maxPhotoHeight * a)))) : photoWidth
  const currentAspect = photoAspects[photoIndex] || fallbackAspect
  const pageHeight = currentAspect ? Math.round(Math.min(pageWidth / currentAspect, maxPhotoHeight)) : photoHeight
  const innerCard = L.tablet ? { backgroundColor: C.bg, borderWidth: 1, borderColor: '#e9e5df', borderRadius: 12, padding: 12 } : null
  const photoBox = index => { const a = photoAspects[index]; if (!a) return null; const w = Math.min(pageWidth, pageHeight * a); return { width: Math.round(w), height: Math.round(w / a) } }
  async function toggle() { setBusy(true); setError(''); try { const { error: err } = await supabase.rpc('reopen_returned_post', { p_post_id: post.id }); if (err) throw err; setPost({ ...post, status: 'active' }); notifyPostsChanged(); toast('Post reopened.') } catch (e) { const message = errorMessage(e, 'Could not complete this action. Please try again.'); setError(message); toast(message, 'error') } finally { setBusy(false) } }
  async function claim() {
    if (claimDetails.trim().length < 10) { const message = 'Please provide at least 10 characters.'; setError(message); toast(message, 'error'); return }
    setBusy(true); setError('')
    try {
      const { data: claimId, error: err } = await supabase.rpc('create_post_claim', { p_post_id: post.id, p_details: claimDetails.trim() })
      if (err) throw err
      setClaimOpen(false); setClaimDetails(''); toast('Request sent.')
      router.push({ pathname: '/(dashboard)/request/[id]', params: { id: claimId } })
    } catch (e) {
      if (e.code === '23505' || e.message === 'A handover is already in progress.') {
        const state = await loadRequestState()
        if (state?.own_claim_id) { setClaimOpen(false); router.push({ pathname: '/(dashboard)/request/[id]', params: { id: state.own_claim_id } }); return }
        if (state?.handover_in_progress) { setClaimOpen(false); toast('A handover is already in progress.', 'error'); return }
      }
      const message = errorMessage(e, 'Could not send your request. Please try again.'); setError(message); toast(message, 'error')
    } finally { setBusy(false) }
  }
  async function remove() { setBusy(true); setError(''); try { await deletePost(post.id); notifyPostsChanged(); router.replace('/(dashboard)/profile'); toast('Post deleted.') } catch (e) { const message = errorMessage(e, 'Could not complete this action. Please try again.'); setError(message); setDeleteOpen(false); toast(message, 'error') } finally { setBusy(false) } }
  async function report() { if (reason.trim().length < 5) { const message = 'Please provide at least 5 characters.'; setError(message); toast(message, 'error'); return } setBusy(true); try { const { error: err } = await supabase.from('post_reports').insert({ post_id: post.id, reason: reason.trim() }); if (err) throw err; setReportOpen(false); toast('Report submitted.'); setReason(''); setError('') } catch (e) { const message = errorMessage(e, 'Could not submit your report. Please try again.'); setError(message); toast(message, 'error') } finally { setBusy(false) } }
  if (!post) return <View style={[ui.page, error ? { justifyContent: 'center', padding: 20 } : null]}>{error ? <><Text style={ui.error}>{error}</Text><TouchableOpacity style={[ui.button, { marginBottom: 10 }]} onPress={() => setRetry(v => v + 1)}><Text style={ui.buttonText}>Try again</Text></TouchableOpacity><TouchableOpacity style={ui.outline} onPress={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/feed')}><Text>Back</Text></TouchableOpacity></> : <ScrollView contentContainerStyle={[ui.content, { paddingTop: 12 }]}><View style={[ui.row, { justifyContent: 'space-between', marginBottom: 16 }]}><TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/feed')} accessibilityRole="button" accessibilityLabel="Back" hitSlop={10}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text style={ui.heading}>Post details</Text><View style={{ width: 24 }} /></View><DetailSkeleton /></ScrollView>}</View>
  const own = post.user_id === user?.id
  return <View style={ui.page}><ScrollView contentContainerStyle={[ui.content, { paddingTop: 12, paddingBottom: footerBottomPadding(insets.bottom) }, L.contentStyle]}><View style={[ui.row, { justifyContent: 'space-between', marginBottom: 16 }]}><TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/feed')} accessibilityRole="button" accessibilityLabel="Back" hitSlop={10}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text style={ui.heading}>Post details</Text><View style={{ width: 24 }} /></View>
    <View style={L.wide ? { flexDirection: 'row', gap: 28, alignItems: 'flex-start' } : null}><View style={L.wide ? { width: pageWidth, flexShrink: 0 } : null}>
    {!L.tablet ? post.imageUrls?.length ? <View style={{ width: photoWidth, height: photoWidth, borderRadius: 14, overflow: 'hidden' }}><ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={event => setPhotoIndex(Math.max(0, Math.min(post.imageUrls.length - 1, Math.round(event.nativeEvent.contentOffset.x / Math.min(width - 32, 588)))))} style={{ borderRadius: 14 }}><View style={{ flexDirection: 'row' }}>{post.imageUrls.map((uri, index) => <TouchableOpacity key={index} onPress={() => setPreviewIndex(index)} accessibilityRole="button" accessibilityLabel={`View photo ${index + 1} of ${post.imageUrls.length}`} style={{ width: Math.min(width - 32, 588), height: photoWidth, backgroundColor: C.line }}>{uri ? <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Text style={ui.muted}>Photo unavailable</Text></View>}</TouchableOpacity>)}</View></ScrollView><View pointerEvents="none" style={{ position: 'absolute', right: 10, bottom: 10, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: '#0009' }}><Text accessibilityLiveRegion="polite" style={{ color: 'white', fontSize: 12, fontWeight: '700' }}>{photoIndex + 1}/{post.imageUrls.length}</Text></View></View> : <View style={{ height: 150, borderRadius: 14, backgroundColor: '#efeee9', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="image-outline" size={38} color="#999" /></View> : post.imageUrls?.length ? <><ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={event => setPhotoIndex(Math.max(0, Math.min(post.imageUrls.length - 1, Math.round(event.nativeEvent.contentOffset.x / pageWidth))))}><View style={{ flexDirection: 'row' }}>{post.imageUrls.map((uri, index) => <TouchableOpacity key={index} onPress={() => setPreviewIndex(index)} accessibilityRole="button" accessibilityLabel={`View photo ${index + 1} of ${post.imageUrls.length}`} style={{ width: pageWidth, height: pageHeight, alignItems: 'center', justifyContent: 'center' }}>{uri ? (photoBox(index) ? <View style={[{ borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: '#e9e5df' }, photoBox(index)]}><Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" /></View> : <View style={{ width: '100%', height: '100%', borderRadius: 14, borderWidth: 1, borderColor: '#e9e5df', backgroundColor: '#efeee9', alignItems: 'center', justifyContent: 'center', gap: 8 }}>{photoFailed[index] ? <><Ionicons name="image-outline" size={34} color="#999" /><Text style={ui.muted}>Photo unavailable</Text></> : <><ActivityIndicator color={C.green} /><Text style={ui.muted}>Loading photo…</Text></>}</View>) : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Text style={ui.muted}>Photo unavailable</Text></View>}</TouchableOpacity>)}</View></ScrollView>{post.imageUrls.length > 1 && <Text style={[ui.muted, { fontSize: 12, marginTop: 6 }]} accessibilityLiveRegion="polite">{photoIndex + 1} / {post.imageUrls.length} photos - Swipe or tap to view</Text>}</> : <View style={{ height: L.wide ? photoHeight : 150, borderRadius: 14, backgroundColor: '#efeee9', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="image-outline" size={38} color="#999" /></View>}
    </View><View style={L.tablet ? [{ backgroundColor: C.card, borderWidth: 1, borderColor: '#e9e5df', borderRadius: 16, padding: 20 }, L.wide ? { flex: 1, flexBasis: 0, flexShrink: 1, minWidth: 0 } : { marginTop: 14 }] : null}>
    <View style={[ui.row, { gap: 7, marginTop: L.tablet ? 0 : 12 }]}><Badge label={post.type} type={post.type} /><Badge label={post.status} type={post.status} /></View>
    <Text style={[ui.title, { marginTop: 8, fontSize: 23 }]}>{post.item}</Text>
    <TouchableOpacity onPress={() => router.push({ pathname: '/(dashboard)/user/[id]', params: { id: post.user_id } })} accessibilityRole="button" accessibilityLabel={`View ${post.user}'s profile`} style={[ui.row, { gap: 10, marginTop: 14, paddingVertical: 6 }, innerCard]}><Avatar uri={post.posterAvatar} size={42} /><View style={{ flex: 1, minWidth: 0 }}><Text style={[ui.muted, { fontSize: 12 }]}>Posted by</Text><Text style={{ color: C.text, fontWeight: '700', fontSize: 15 }} numberOfLines={1}>{post.user}</Text></View><Ionicons name="chevron-forward" size={20} color={C.muted} /></TouchableOpacity>
    <View style={L.tablet ? [innerCard, { marginTop: 12 }] : { marginTop: 10 }}><Text style={{ color: C.text, fontSize: 15, lineHeight: 22 }}>{post.description}</Text></View>
    <View style={[ui.row, { alignItems: 'flex-start', gap: 8, marginTop: 14 }]}><Ionicons name="location-outline" size={19} color={C.text} /><Text style={{ flex: 1, color: C.text, lineHeight: 20 }}><Text style={{ fontWeight: '700' }}>{post.type === 'lost' ? 'Last seen at: ' : 'Found at: '}</Text>{post.location}</Text></View>
    <View style={[ui.row, { alignItems: 'flex-start', gap: 8, marginTop: 10 }]}><Ionicons name="calendar-outline" size={19} color={C.text} /><Text style={{ flex: 1, color: C.text, lineHeight: 20 }}><Text style={{ fontWeight: '700' }}>Reported on: </Text>{new Date(post.created_at).toLocaleString()}</Text></View>
    {post.latitude != null && <><MapPreview latitude={post.latitude} longitude={post.longitude} style={L.tablet ? { borderWidth: 1, borderColor: '#e9e5df' } : null} /><TouchableOpacity style={[ui.outline, { marginTop: 8 }]} onPress={() => setMapOpen(true)}><Text style={{ color: C.green, fontWeight: '700' }}>View reported location</Text></TouchableOpacity></>}
    {!!error && !claimOpen && !reportOpen && <Text style={ui.error} accessibilityLiveRegion="polite">{error}</Text>}
    </View></View>

  </ScrollView>
    {own && <View style={{ backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.line, paddingHorizontal: 16, paddingTop: 10, paddingBottom: footerBottomPadding(insets.bottom) }}><View style={[{ width: '100%', maxWidth: L.tablet ? L.contentWidth : 588, alignSelf: 'center', gap: 8 }, L.wide && { flexDirection: 'row' }]}><TouchableOpacity style={[ui.button, L.wide && { flex: 1 }]} onPress={() => router.push({ pathname: '/(dashboard)/post-requests', params: { postId: post.id, postTitle: post.item } })} accessibilityRole="button"><Text style={ui.buttonText}>View requests</Text></TouchableOpacity><View style={[{ flexDirection: compactActions ? 'column' : 'row', gap: 8 }, L.wide && { flex: 1.4 }]}><TouchableOpacity style={[ui.outline, { flex: compactActions ? undefined : 1 }]} onPress={() => router.push({ pathname: '/(dashboard)/edit/[id]', params: { id: post.id } })} accessibilityRole="button"><Text>Edit post</Text></TouchableOpacity>{post.status === 'returned' && <TouchableOpacity style={[ui.outline, { flex: compactActions ? undefined : 1 }]} disabled={busy} onPress={toggle} accessibilityRole="button"><Text>Reopen post</Text></TouchableOpacity>}<TouchableOpacity style={[ui.outline, { flex: compactActions ? undefined : 1 }]} onPress={() => setDeleteOpen(true)} accessibilityRole="button"><Text style={{ color: '#a63429' }}>Delete post</Text></TouchableOpacity></View></View></View>}
    {!own && <View style={{ backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.line, paddingHorizontal: 16, paddingTop: 10, paddingBottom: footerBottomPadding(insets.bottom) }}><View style={[{ width: '100%', maxWidth: L.tablet ? L.contentWidth : 588, alignSelf: 'center' }, L.wide && { flexDirection: 'row', gap: 8 }]}>
      {post.status === 'active' && <MotionPressable disabled={busy || (!requestState && !requestStateError) || (!!requestState?.handover_in_progress && !requestState?.own_claim_id)} style={[requestState?.own_claim_id || requestStateError ? ui.outline : ui.button, L.wide && { flex: 1 }, (!requestState && !requestStateError || (requestState?.handover_in_progress && !requestState?.own_claim_id)) && { opacity: 0.55 }]} onPress={() => { if (requestStateError) { loadRequestState(); return } if (requestState?.own_claim_id) { router.push({ pathname: '/(dashboard)/request/[id]', params: { id: requestState.own_claim_id } }); return } setError(''); setClaimOpen(true) }} accessibilityRole="button"><Text style={requestState?.own_claim_id || requestStateError ? { color: C.green, fontWeight: '700' } : ui.buttonText}>{requestStateError ? 'Retry checking requests' : !requestState ? 'Checking requests...' : requestState.own_claim_id ? 'View your request' : requestState.handover_in_progress ? 'Handover in progress' : post.type === 'found' ? 'This may be mine' : 'I found this item'}</Text></MotionPressable>}
      <View style={[{ flexDirection: compactActions ? 'column' : 'row', gap: 8, marginTop: post.status === 'active' ? 8 : 0 }, L.wide && { flex: 1.4, marginTop: 0 }]}>
        <TouchableOpacity style={[ui.outline, { flex: compactActions ? undefined : 1 }]} onPress={() => { setError(''); setContactOpen(true) }} accessibilityRole="button"><View style={[ui.row, { gap: 8 }]}><MaterialCommunityIcons name="phone-outline" size={19} color={C.green} /><Text style={{ color: C.text, fontWeight: '600', flexShrink: 1 }}>Contact poster</Text></View></TouchableOpacity>
        <TouchableOpacity style={[ui.outline, { flex: compactActions ? undefined : 1 }]} onPress={() => { setError(''); setReportOpen(true) }} accessibilityRole="button"><View style={[ui.row, { gap: 8 }]}><MaterialCommunityIcons name="flag-outline" size={19} color={C.text} /><Text style={{ color: C.text, fontWeight: '600', flexShrink: 1 }}>Report post</Text></View></TouchableOpacity>
      </View>
    </View></View>}
    <ReportedLocationSheet locationLabel={post.location} visible={mapOpen} onClose={() => setMapOpen(false)} value={post.latitude == null ? null : { latitude: post.latitude, longitude: post.longitude }} /><PhotoPreview photos={post.imageUrls || []} index={previewIndex} onClose={() => setPreviewIndex(null)} />
    <Modal visible={claimOpen} transparent animationType="fade" onRequestClose={() => setClaimOpen(false)}><KeyboardDialog active={claimOpen}><View style={[ui.card, { padding: 20 }]}><Text style={ui.heading}>{post.type === 'found' ? 'Request this item' : 'Respond to this post'}</Text><Text style={[ui.muted, { marginVertical: 12, lineHeight: 20 }]}>{post.type === 'found' ? 'Describe a detail that helps the finder recognize your item. Only you and the poster can see this request.' : 'Describe where or how you found the item. Only you and the poster can see this request.'}</Text><View style={{ backgroundColor: C.sage, borderRadius: 10, padding: 10, marginBottom: 12 }}><Text style={{ color: C.green, lineHeight: 20 }}>Arrange a safe handover and avoid sharing sensitive information. Some offensive words are masked.</Text></View><TextInput multiline maxLength={1000} value={claimDetails} onChangeText={setClaimDetails} placeholder="Add details (at least 10 characters)" style={[ui.input, { minHeight: 90, textAlignVertical: 'top' }]} />{!!error && <Text style={ui.error}>{error}</Text>}<TouchableOpacity disabled={busy} style={[ui.button, { marginTop: 12 }]} onPress={claim}><Text style={ui.buttonText}>{busy ? 'Sending...' : 'Send request'}</Text></TouchableOpacity><TouchableOpacity style={[ui.outline, { marginTop: 10 }]} onPress={() => { setClaimOpen(false); setError('') }}><Text>Cancel</Text></TouchableOpacity></View></KeyboardDialog></Modal>
    <Modal visible={deleteOpen} transparent animationType="fade" onRequestClose={() => setDeleteOpen(false)}><View style={{ flex: 1, justifyContent: 'center', backgroundColor: '#0008', padding: 24 }}><View style={[ui.card, { padding: 20 }]}><Text style={ui.heading}>Delete this post?</Text><Text style={[ui.muted, { marginVertical: 12 }]}>This cannot be undone.</Text><TouchableOpacity style={ui.button} disabled={busy} onPress={remove}><Text style={ui.buttonText}>Delete post</Text></TouchableOpacity><TouchableOpacity style={[ui.outline, { marginTop: 10 }]} onPress={() => setDeleteOpen(false)}><Text>Cancel</Text></TouchableOpacity></View></View></Modal>
    <Modal visible={contactOpen || reportOpen} transparent animationType="fade" onRequestClose={() => { setContactOpen(false); setReportOpen(false) }}><KeyboardDialog active={contactOpen || reportOpen}><View style={[ui.card, { padding: 20 }]}><Text style={ui.heading}>{contactOpen ? 'Contact poster' : 'Report post'}</Text>{contactOpen ? <><Text style={[ui.muted, { marginTop: 16, lineHeight: 21 }]}>Send a request from this post, then use the private conversation in Requests and handovers to contact the poster.</Text><Text style={[ui.muted, { marginTop: 14, lineHeight: 20 }]}>Arrange a safe handover and avoid sharing sensitive information.</Text></> : <><Text style={[ui.muted, { marginVertical: 12 }]}>Tell us what is wrong with this post.</Text><TextInput style={[ui.input, { minHeight: 90 }]} multiline maxLength={1000} value={reason} onChangeText={setReason} placeholder="Reason for report" />{!!error && <Text style={ui.error}>{error}</Text>}<TouchableOpacity style={[ui.button, { marginTop: 12 }]} disabled={busy} onPress={report}><Text style={ui.buttonText}>Submit report</Text></TouchableOpacity></>}<TouchableOpacity style={[ui.outline, { marginTop: 12 }]} onPress={() => { setContactOpen(false); setReportOpen(false); setError('') }}><Text>Close</Text></TouchableOpacity></View></KeyboardDialog></Modal>
  </View>
}
