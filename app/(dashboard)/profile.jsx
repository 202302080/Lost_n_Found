import { ScrollView, Text, TouchableOpacity, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Avatar, MenuRow, PageHeader, menuGroup } from '../../components/AccountUI'
import { C, ui } from '../../components/AppUI'
import { useUser } from '../../hooks/useUser'

export default function Profile() {
  const router = useRouter(); const insets = useSafeAreaInsets(); const { user } = useUser()
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() || 'CVSU user'
  return <View style={ui.page}><ScrollView contentContainerStyle={[ui.content, { paddingTop: 0 }]}><PageHeader title="Profile" showBrand /><View style={{ alignItems: 'center', marginBottom: 24 }}><Avatar uri={user?.profilePic} size={112} /><Text style={[ui.heading, { marginTop: 12, textAlign: 'center' }]}>{name}</Text><Text style={[ui.muted, { marginTop: 4, textAlign: 'center' }]}>{user?.email}</Text><TouchableOpacity accessibilityRole="button" onPress={() => router.push('/(dashboard)/edit-profile')} style={[ui.outline, { marginTop: 14, borderColor: C.green, minWidth: 132 }]}><Text style={{ color: C.green, fontWeight: '700' }}>Edit profile</Text></TouchableOpacity></View><View style={menuGroup}><MenuRow icon="document-text-outline" title="My posts" onPress={() => router.push('/(dashboard)/my-posts')} /><MenuRow icon="people-outline" title="Requests and handovers" onPress={() => router.push({ pathname: '/(dashboard)/claims', params: { postId: '', postTitle: '' } })} /><MenuRow icon="settings-outline" title="Settings" last onPress={() => router.push('/(dashboard)/settings')} /></View></ScrollView></View>
}
