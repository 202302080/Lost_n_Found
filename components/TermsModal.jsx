import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { C, ui } from './AppUI'

const sections = [
  ['Using Found IT!', 'Found IT! helps the CvSU community share information about lost and found belongings and arrange their return. Use the app only for genuine lost and found activity.'],
  ['Your account', 'Use your own verified CVSU email and keep your login details private. You are responsible for activity on your account.'],
  ['Posts and conversations', 'Provide accurate information and only share photos and details you have permission to use. Do not post misleading claims, harass others, impersonate anyone, or share another person’s private information without permission.'],
  ['Safe handovers', 'Check ownership carefully, arrange a safe meeting place, and confirm a handover only after the item has been returned. Do not share passwords, identification numbers, or other sensitive information.'],
  ['Reports and account access', 'Use the reporting and blocking tools if you encounter inappropriate content or behavior. Access or content may be restricted when necessary to address misuse.'],
  ['Availability and responsibility', 'The app helps people connect but cannot guarantee that an item will be found, that a claim is genuine, or that a handover will occur. Use your judgment when communicating and meeting with others.'],
  ['Affiliation and trademarks', 'Found IT! is not affiliated with Cavite State University (CvSU). CvSU and the CvSU logo are trademarks of Cavite State University. All other trademarks are the property of their respective owners.'],
]

export default function TermsModal({ visible, onClose }) {
  const insets = useSafeAreaInsets()
  return <Modal visible={visible} statusBarTranslucent animationType="slide" onRequestClose={onClose}>
    {visible && <StatusBar style="dark" translucent backgroundColor="transparent" />}
    <View style={[ui.page, { paddingTop: insets.top }]}>
      <View style={{ borderBottomWidth: 1, borderBottomColor: '#e9e5df' }}><View style={{ width: '100%', maxWidth: 620, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: 12, gap: 8 }}>
        <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Back" style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity>
        <Text accessibilityRole="header" style={[ui.heading, { flex: 1 }]}>Terms and Conditions</Text>
      </View></View>
      <ScrollView contentContainerStyle={[ui.content, { paddingTop: 18, paddingBottom: Math.max(insets.bottom + 24, 32) }]}>
        <Text style={[ui.muted, { lineHeight: 21, marginBottom: 6 }]}>Please read these terms before using Found IT!.</Text>
        {sections.map(([title, body]) => <View key={title} style={{ marginTop: 20 }}><Text style={[ui.heading, { fontSize: 17, marginBottom: 6 }]}>{title}</Text><Text style={{ color: C.text, fontSize: 15, lineHeight: 23 }}>{body}</Text></View>)}
      </ScrollView>
    </View>
  </Modal>
}
