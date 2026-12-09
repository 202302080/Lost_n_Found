import { useLocalSearchParams } from 'expo-router'
import PostForm from '../../components/PostForm'

export default function CreatePost() {
  const { type } = useLocalSearchParams()
  return <PostForm initialType={type === 'found' ? 'found' : 'lost'} showBack backHref="/(dashboard)/actions" doneHref="/(dashboard)/my-posts" />
}
