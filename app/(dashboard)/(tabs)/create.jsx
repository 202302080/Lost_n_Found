import { Redirect } from 'expo-router'
import PostForm from '../../../components/PostForm'
import { useIsAdmin } from '../../../hooks/useIsAdmin'

export default function Create() {
  const { isAdmin } = useIsAdmin()
  // The middle administrator button opens the Actions hub instead, so the
  // member post form is also reachable as a stack screen.
  if (isAdmin) return <Redirect href="/(dashboard)/create-post" />
  return <PostForm />
}
