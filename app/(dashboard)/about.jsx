import { Image, ScrollView, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import Constants from 'expo-constants'
import { C, ui } from '../../components/AppUI'
import { PageHeader } from '../../components/AccountUI'

export default function About() {
  const router = useRouter()
  const version = Constants.expoConfig?.version || 'Unavailable'
  return <View style={ui.page}>
    <ScrollView contentContainerStyle={[ui.content, { paddingTop: 0 }]}>
      <PageHeader title="About" onBack={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/profile')} />
      <View style={{ alignItems: 'center', marginBottom: 28 }}>
        <Image source={require('../../assets/img/logo.png')} resizeMode="contain" accessibilityLabel="Found IT logo" style={{ width: 92, height: 92, borderRadius: 20 }} />
        <Text style={[ui.heading, { marginTop: 12 }]}>Found IT!</Text>
        <Text style={[ui.muted, { marginTop: 4 }]}>Version {version}</Text>
      </View>
      <Text style={[ui.heading, { fontSize: 17, marginBottom: 8 }]}>About the app</Text>
      <Text style={{ color: C.text, fontSize: 15, lineHeight: 23 }}>Found IT! helps the CvSU community share lost and found items and connect to return belongings.</Text>
      <Text style={[ui.heading, { fontSize: 17, marginTop: 24, marginBottom: 8 }]}>Affiliation and trademarks</Text>
      <Text style={[ui.muted, { lineHeight: 21 }]}>Found IT! is not affiliated with Cavite State University (CvSU). CvSU and the CvSU logo are trademarks of Cavite State University. All other trademarks are the property of their respective owners.</Text>
    </ScrollView>
  </View>
}
