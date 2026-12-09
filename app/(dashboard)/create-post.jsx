import { useLocalSearchParams } from 'expo-router'
import PostForm from '../../components/PostForm'
import { useIsAdmin } from '../../hooks/useIsAdmin'

export default function CreatePost() {
  const { type } = useLocalSearchParams()
  const { isAdmin } = useIsAdmin()
  // Members open this from the floating create button; administrators from Actions.
  return <PostForm initialType={type === 'found' ? 'found' : 'lost'} showBack backHref={isAdmin ? '/(dashboard)/actions' : '/(dashboard)/feed'} doneHref={isAdmin ? '/(dashboard)/my-posts' : '/(dashboard)/feed'} />
}
