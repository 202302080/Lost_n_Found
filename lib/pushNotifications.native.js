import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { supabase } from './supabase'
import { pushSetupError } from './pushSetupErrors'

const TOKEN_KEY = '@foundit/push-token'
const unavailable = () => Constants.executionEnvironment === 'storeClient' || Constants.appOwnership === 'expo'
export async function getPushState() {
  if (unavailable()) return 'development-build-required'
  const token = await AsyncStorage.getItem(TOKEN_KEY)
  if (!token) return 'disabled'
  const Notifications = await import('expo-notifications')
  const permission = await Notifications.getPermissionsAsync()
  if (!permission.granted) { await unregisterPushDevice(); return 'disabled' }
  const { error } = await supabase.rpc('register_push_device', { p_token: token })
  if (error) throw error
  return 'enabled'
}
export async function enablePush() {
  if (unavailable()) throw new Error('Phone notifications require a development build.')
  const projectId = Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId
  if (!projectId) throw new Error('Phone notifications need an Expo project ID and a development build.')
  const Notifications = await import('expo-notifications')
  let permission
  try {
    if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('updates', { name: 'Request and message updates', importance: Notifications.AndroidImportance.DEFAULT })
    permission = await Notifications.getPermissionsAsync()
    if (!permission.granted) permission = await Notifications.requestPermissionsAsync()
  } catch (error) { throw pushSetupError('permission', error, Platform.OS) }
  if (!permission.granted) throw new Error('Notifications are off. Allow them in your phone settings to receive updates.')
  let token
  try { token = (await Notifications.getExpoPushTokenAsync({ projectId })).data }
  catch (error) { throw pushSetupError('token', error, Platform.OS) }
  // Keep the token locally even if the network response is uncertain so logout can remove it.
  await AsyncStorage.setItem(TOKEN_KEY, token)
  const { error } = await supabase.rpc('register_push_device', { p_token: token })
  if (error) throw pushSetupError('registration', error, Platform.OS)
  return 'enabled'
}
export async function unregisterPushDevice() {
  const token = await AsyncStorage.getItem(TOKEN_KEY)
  if (!token) return
  const { error } = await supabase.rpc('unregister_push_device', { p_token: token })
  if (error) throw error
  await AsyncStorage.removeItem(TOKEN_KEY)
}
export async function listenForPushResponses(onOpen, onReceived) {
  if (unavailable()) return () => {}
  const Notifications = await import('expo-notifications')
  Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }) })
  const seen = new Set()
  const handleResponse = response => {
    const id = response?.notification?.request?.content?.data?.notificationId
    if (!id || seen.has(id)) return
    seen.add(id); onOpen(); Notifications.clearLastNotificationResponseAsync().catch(() => {})
  }
  const listener = Notifications.addNotificationResponseReceivedListener(handleResponse)
  const received = Notifications.addNotificationReceivedListener(notification => {
    if (notification.request.content.data?.notificationId) onReceived?.()
  })
  try { const last = await Notifications.getLastNotificationResponseAsync(); if (last) handleResponse(last) }
  catch (_) { /* Live listeners still work if the last response cannot be read. */ }
  return () => { listener.remove(); received.remove() }
}
