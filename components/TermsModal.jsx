import { useEffect, useState } from 'react'
import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { C, ui } from './AppUI'

const terms = [
  ['Using Found IT!', 'Found IT! helps the CvSU community share information about lost and found belongings and arrange their return. Use the app only for genuine lost and found activity.'],
  ['Your account', 'Use your own verified CvSU email, keep your login details private, and tell the project team if you believe your account has been compromised. A verified email does not guarantee a person or claim is genuine.'],
  ['Posts and conversations', 'Provide accurate information and only share photos and details you have permission to use. Do not make false claims, impersonate others, threaten or harass anyone, send spam, or disclose another person’s private information without permission.'],
  ['Scams and sensitive information', 'Do not demand payment or pressure someone to pay to recover an item. Never ask for or share passwords, account verification codes, bank details, or full identification numbers. Do not use contact information for unrelated purposes.'],
  ['Contact details', 'After a request is accepted, the poster and requester can see each other’s supplied contact number and Messenger account while the handover is active. Someone may retain details they have already copied.'],
  ['Safe handovers', 'Check ownership using a detail not shown publicly. Choose a safe meeting place and check the item before completing the handover. Share the app’s handover QR or code only after receiving the item. This code is different from a login or email verification code.'],
  ['Reports and account access', 'Use the reporting and blocking tools for unsafe behavior. Access or content may be restricted to address misuse. Reporting and review tools are being developed; a submission does not guarantee a particular outcome or response time.'],
  ['Privacy and data', 'The Privacy Notice explains what information the app uses and shares. You acknowledge that notice when agreeing to these terms. Do not upload sensitive information that is not needed to return an item.'],
  ['Availability and responsibility', 'The app helps people connect but cannot guarantee that an item will be found, a claim is genuine, or a handover will occur. Use your judgment when communicating and meeting with others.'],
  ['Affiliation and trademarks', 'Found IT! is not affiliated with Cavite State University (CvSU). CvSU and the CvSU logo are trademarks of Cavite State University. All other trademarks are the property of their respective owners.'],
  ['Changes', 'The project team may update these terms as the app changes. Review updated terms when they are made available.'],
]
const privacy = [
  ['Who operates the app', 'Found IT! is operated by the project team. A contact for privacy requests and a formal data-retention schedule have not yet been provided; the team must supply these before launch.'],
  ['Information used', 'The app uses account details such as your CvSU email and profile name; posts, photos and optional map locations; request descriptions and contact details; conversations, reports and handover status. If you enable phone notifications, a device notification token is stored.'],
  ['Why it is used', 'Information is used to provide accounts, show lost and found posts, coordinate requests and handovers, deliver enabled notifications, limit abuse and record reports. The app masks some listed offensive words; this is not a complete safety filter.'],
  ['Legal basis', 'The project team has not yet documented the legal basis for each use of personal information. The team must determine and publish that information before launch.'],
  ['Who can see it', 'Verified users can browse posts and profiles. Request details and conversations are restricted to participants. During an accepted handover, participants can see the contact details supplied by the other person. A recipient may keep details they have copied. Reports are recorded for review by authorized project personnel when moderation tools are available.'],
  ['Service providers', 'The app uses Supabase for account, database and file services, and Expo services for enabled push notifications. Map tiles are supplied by OpenStreetMap services; opening a map may connect your device to the map provider.'],
  ['Retention and deletion', 'The project team has not yet established a complete retention schedule or privacy-request contact. Some data is removed when its associated account, post or request is deleted; stored files and operational records may require separate handling. Do not assume a report or its evidence will remain after the associated request is deleted.'],
  ['Your choices and rights', 'Philippine data privacy law provides rights that may apply to your personal data, including rights to be informed, access, correction, objection, erasure or blocking, and complaint. How a request is handled depends on the law and the circumstances. The project team needs to publish a contact and process for these requests.'],
  ['Security', 'The app uses access controls and other safeguards, but no service can guarantee absolute security. Do not share passwords, login or email verification codes, bank information, or unnecessary identity details.'],
]

export default function TermsModal({ visible, onClose, document = 'terms' }) {
  const insets = useSafeAreaInsets(); const [page, setPage] = useState(document)
  useEffect(() => { if (visible) setPage(document) }, [visible, document])
  const isPrivacy = page === 'privacy'
  return <Modal visible={visible} statusBarTranslucent animationType="slide" onRequestClose={() => isPrivacy && document === 'terms' ? setPage('terms') : onClose()}>
    {visible && <StatusBar style="dark" translucent backgroundColor="transparent" />}
    <View style={[ui.page, { paddingTop: insets.top }]}><View style={{ borderBottomWidth: 1, borderBottomColor: C.line }}><View style={{ width: '100%', maxWidth: 620, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: 12, gap: 8 }}><TouchableOpacity onPress={() => isPrivacy && document === 'terms' ? setPage('terms') : onClose()} accessibilityRole="button" accessibilityLabel="Back" style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity><Text accessibilityRole="header" style={[ui.heading, { flex: 1 }]}>{isPrivacy ? 'Privacy Notice' : 'Terms and Conditions'}</Text></View></View>
      <ScrollView key={page} contentContainerStyle={[ui.content, { paddingTop: 18, paddingBottom: Math.max(insets.bottom + 24, 32) }]}><Text style={[ui.muted, { lineHeight: 21, marginBottom: 6 }]}>{isPrivacy ? 'Please read how Found IT! handles information.' : 'Please read these terms before using Found IT!.'}</Text>{(isPrivacy ? privacy : terms).map(([title, body]) => <View key={title} style={{ marginTop: 20 }}><Text accessibilityRole="header" style={[ui.heading, { fontSize: 17, marginBottom: 6 }]}>{title}</Text><Text style={{ color: C.text, fontSize: 15, lineHeight: 23 }}>{body}</Text></View>)}{!isPrivacy && <TouchableOpacity accessibilityRole="link" onPress={() => setPage('privacy')} style={{ minHeight: 48, justifyContent: 'center', marginTop: 18 }}><Text style={{ color: C.green, fontWeight: '700' }}>Read the Privacy Notice</Text></TouchableOpacity>}</ScrollView>
    </View>
  </Modal>
}
