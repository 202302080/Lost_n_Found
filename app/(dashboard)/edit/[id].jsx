import { DetailSkeleton } from '../../../components/MotionUI'
import { errorMessage } from '../../../lib/errors'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import PostForm from '../../../components/PostForm'
import { getOwnPostContact, getPost } from '../../../lib/data'
import { useUser } from '../../../hooks/useUser'
import { C, ui } from '../../../components/AppUI'
export default function Edit() {
  const router = useRouter(); const { id } = useLocalSearchParams(); const { user } = useUser(); const [retry, setRetry] = useState(0); const [post, setPost] = useState(null); const [error, setError] = useState('')
  useEffect(() => { let active = true; setPost(null); setError(''); getPost(id).then(async p => { if (!active) return; if (p.user_id !== user?.id) { setError('You can only edit your own posts.'); return } const contact = await getOwnPostContact(id); if (active) setPost({ ...p, ...contact }) }).catch(e => { if (active) setError(errorMessage(e, e.message === 'This post is unavailable or has been removed.' ? e.message : 'Could not load this post. Please try again.')) }); return () => { active = false } }, [id, user?.id, retry])
  if (!post) return <View style={[ui.page, { justifyContent: 'center' }]}>{error ? <><Text style={ui.error}>{error}</Text><TouchableOpacity style={[ui.button, { marginBottom: 10 }]} onPress={() => setRetry(v => v + 1)}><Text style={ui.buttonText}>Try again</Text></TouchableOpacity><TouchableOpacity style={ui.outline} onPress={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/profile')}><Text>Back</Text></TouchableOpacity></> : <DetailSkeleton form />}</View>
  return <PostForm key={post.id} initial={post} />
}
