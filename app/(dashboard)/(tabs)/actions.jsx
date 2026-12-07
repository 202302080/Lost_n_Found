import { ScrollView, Text, View } from 'react-native'
import { Redirect, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import AdminActionTile from '../../../components/admin/AdminActionTile'
import { C, ui } from '../../../components/AppUI'
import { useIsAdmin } from '../../../hooks/useIsAdmin'
import { useUser } from '../../../hooks/useUser'
import { useTabletLayout } from '../../../lib/tabletLayout'

function SectionTitle({ children, subtitle }) {
  return <View style={{ marginTop: 22, marginBottom: 10 }}>
    <Text accessibilityRole="header" style={[ui.heading, { fontSize: 18 }]}>{children}</Text>
    {!!subtitle && <Text style={[ui.muted, { fontSize: 13, marginTop: 3, lineHeight: 19 }]}>{subtitle}</Text>}
  </View>
}

export default function Actions() {
  const router = useRouter(); const insets = useSafeAreaInsets(); const { user } = useUser()
  const { isAdmin, loading } = useIsAdmin()
  const { contentStyle } = useTabletLayout({ maxWidth: 868 })
  // Members have no Actions tab. Keep the route safe if it is opened directly.
  if (!loading && !isAdmin) return <Redirect href="/(dashboard)/feed" />
  const displayName = [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() || 'CVSU user'
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning,' : hour < 18 ? 'Good afternoon,' : 'Good evening,'
  const administration = [
    { icon: 'grid-outline', title: 'Overview', subtitle: 'Counts, trends and recent activity.', onPress: () => router.push('/(dashboard)/admin') },
    { icon: 'shield-checkmark-outline', title: 'Moderation queue', subtitle: 'Review reports and handover requests.', onPress: () => router.push('/(dashboard)/admin/moderation') },
    { icon: 'people-outline', title: 'Users', subtitle: 'Accounts, roles and access.', onPress: () => router.push('/(dashboard)/admin/users') },
  ]
  const publishing = [
    { icon: 'add-circle-outline', title: 'Create a post', subtitle: 'Publish a lost or found item report.', onPress: () => router.push('/(dashboard)/create-post') },
    { icon: 'albums-outline', title: 'Browse all posts', subtitle: 'Search every active and returned item.', onPress: () => router.push('/(dashboard)/all-posts') },
  ]
  const activity = [
    { icon: 'document-text-outline', title: 'My posts', subtitle: 'View your reports and archive.', onPress: () => router.push('/(dashboard)/my-posts') },
    { icon: 'swap-horizontal-outline', title: 'My requests', subtitle: 'Requests you sent and received.', onPress: () => router.push('/(dashboard)/my-requests') },
    { icon: 'flag-outline', title: 'My reports', subtitle: 'Reports and administrator replies.', onPress: () => router.push('/(dashboard)/my-reports') },
  ]
  const upcoming = [
    { icon: 'cube-outline', title: 'Items and claims', subtitle: 'Reports, categories and claim verification.', badge: 'Soon' },
    { icon: 'notifications-outline', title: 'Notifications', subtitle: 'Announcements and delivery status.', badge: 'Soon' },
    { icon: 'bar-chart-outline', title: 'Reports', subtitle: 'Summaries, exports and trends.', badge: 'Soon' },
    { icon: 'lock-closed-outline', title: 'Security', subtitle: 'Sessions, logins and suspicious activity.', badge: 'Soon' },
    { icon: 'list-outline', title: 'Audit log', subtitle: 'Every administrative action.', badge: 'Soon' },
  ]
  return <ScrollView style={ui.page} contentContainerStyle={[ui.content, { paddingTop: 18, paddingBottom: Math.max(insets.bottom, 24), flexGrow: 1 }, contentStyle]}>
    <Text style={{ color: C.muted, fontSize: 14 }}>{greeting}</Text>
    <Text accessibilityRole="header" style={[ui.title, { fontSize: 24, marginTop: 3 }]}>{displayName}</Text>
    <Text style={[ui.muted, { lineHeight: 21, marginTop: 6 }]}>Moderation, member tools and quick links. Choose where to go next.</Text>
    <SectionTitle subtitle="The current state of the app, reports waiting for review and account access.">Moderation</SectionTitle>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {administration.map(item => <AdminActionTile key={item.title} {...item} />)}
    </View>
    <SectionTitle subtitle="Administrators keep access to the member posting and browsing tools.">Publish and browse</SectionTitle>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {publishing.map(item => <AdminActionTile key={item.title} {...item} />)}
    </View>
    <SectionTitle subtitle="Your own posts, response requests and reports.">Your activity</SectionTitle>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {activity.map(item => <AdminActionTile key={item.title} {...item} />)}
    </View>
    <SectionTitle subtitle="These modules arrive in later phases.">Administrator tools</SectionTitle>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {upcoming.map(item => <AdminActionTile key={item.title} {...item} />)}
    </View>
  </ScrollView>
}
