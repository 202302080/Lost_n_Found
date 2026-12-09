import { Redirect, useLocalSearchParams } from 'expo-router'
import { useIsAdmin } from '../../hooks/useIsAdmin'
import { FeedScreen } from './(tabs)/feed'

export default function AllPosts() {
  const { isAdmin } = useIsAdmin()
  const { type } = useLocalSearchParams()
  if (!isAdmin) return <Redirect href={{ pathname: '/(dashboard)/feed', params: ['lost', 'found'].includes(type) ? { walkthroughType: type } : {} }} />
  return <FeedScreen allPosts />
}
