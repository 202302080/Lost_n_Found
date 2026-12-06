import { useRouter } from 'expo-router'
import { Claims } from './(tabs)/claims'

export default function MyRequests() {
  const router = useRouter()
  return <Claims onBack={() => router.canGoBack() ? router.back() : router.replace('/(dashboard)/profile')} />
}
