import { Image, ScrollView, Text, TouchableOpacity, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import Constants from 'expo-constants'
import { C, ui } from '../../components/AppUI'

const changes = [
  'Share lost and found posts with photos and a reported location.',
  'Review requests, exchange private messages, and confirm handovers.',
  'Browse post and request archives and manage your profile.',
]

export default function About() {
  const router = useRouter()
  const version = Constants.expoConfig?.version || 'Unavailable'
  return <View style={ui.page}>
    <ScrollView contentContainerStyle={[ui.content, { paddingTop: 16 }]}>
      <View style={[ui.row, { gap: 12, marginBottom: 26 }]}>
        <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/settings')} accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} style={{ minWidth: 32, minHeight: 44, justifyContent: 'center' }}><Ionicons name="chevron-back" size={24} color={C.text} /></TouchableOpacity>
        <Text style={[ui.title, { fontSize: 24 }]}>About</Text>
      </View>
      <View style={{ alignItems: 'center', marginBottom: 28 }}>
        <Image source={require('../../assets/img/logo.png')} resizeMode="contain" accessibilityLabel="Found IT logo" style={{ width: 92, height: 92, borderRadius: 20 }} />
        <Text style={[ui.heading, { marginTop: 12 }]}>Found IT!</Text>
        <Text style={[ui.muted, { marginTop: 4 }]}>Version {version}</Text>
      </View>
      <Text style={[ui.heading, { fontSize: 17, marginBottom: 8 }]}>About the app</Text>
      <Text style={{ color: C.text, fontSize: 15, lineHeight: 23 }}>Found IT! helps the CvSU community share lost and found items and connect to return belongings.</Text>
      <Text style={[ui.heading, { fontSize: 17, marginTop: 26, marginBottom: 10 }]}>Changelog</Text>
      <View style={[ui.card, { padding: 16 }]}>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>Current development version</Text>
        <Text style={[ui.muted, { marginTop: 3, marginBottom: 12 }]}>Version {version}</Text>
        {changes.map(change => <View key={change} style={{ flexDirection: 'row', marginTop: 8, gap: 10 }}><Text style={{ color: C.green, fontSize: 15 }}>•</Text><Text style={{ flex: 1, color: C.text, fontSize: 14, lineHeight: 21 }}>{change}</Text></View>)}
      </View>
      <Text style={[ui.heading, { fontSize: 17, marginTop: 18, marginBottom: 8 }]}>Affiliation and trademarks</Text>
      <Text style={[ui.muted, { lineHeight: 21 }]}>Found IT! is not affiliated with Cavite State University (CvSU). CvSU and the CvSU logo are trademarks of Cavite State University. All other trademarks are the property of their respective owners.</Text>
    </ScrollView>
  </View>
}
