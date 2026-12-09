import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useRouter } from 'expo-router'
import { useUser } from '../hooks/useUser'
import { supabase } from '../lib/supabase'
import { enablePush, getPushState, listenForPushResponses, unregisterPushDevice } from '../lib/pushNotifications'

const Context = createContext(null)
export function useNotifications() { return useContext(Context) }
export function NotificationsProvider({ children }) {
  const { user } = useUser(); const router = useRouter(); const [unread, setUnread] = useState(null); const [unreadMessages, setUnreadMessages] = useState(0); const [pushState, setPushState] = useState('checking'); const [pushBusy, setPushBusy] = useState(false)
  const [notificationsVersion, setNotificationsVersion] = useState(0)
  const revision = useRef(0)
  const lastUnread = useRef(null)
  const refresh = useCallback(async () => {
    if (!user?.id) return
    const current = ++revision.current
    const unreadQuery = () => supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('recipient_id', user.id).is('read_at', null)
    const [{ count, error }, messageResult] = await Promise.all([unreadQuery(), unreadQuery().eq('kind', 'message_received')])
    if (current === revision.current) {
      if (!messageResult.error) setUnreadMessages(messageResult.count || 0)
      const next = error ? null : count || 0
      if (next !== null && lastUnread.current !== null && next !== lastUnread.current) setNotificationsVersion(value => value + 1)
      lastUnread.current = next
      setUnread(next)
    }
  }, [user?.id])
  useEffect(() => {
    if (!user?.id) return
    refresh()
    const timer = setInterval(() => { if (AppState.currentState === 'active') refresh() }, 30000)
    const state = AppState.addEventListener('change', value => { if (value === 'active') refresh() })
    return () => { revision.current += 1; lastUnread.current = null; clearInterval(timer); state.remove() }
  }, [user?.id, refresh])
  useEffect(() => {
    if (!user?.id) return
    let active = true
    const changed = () => { if (active) { setNotificationsVersion(value => value + 1); refresh() } }
    const channel = supabase.channel(`notifications:${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${user.id}` }, changed)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${user.id}` }, changed)
      .subscribe(status => { if (status === 'SUBSCRIBED') changed() })
    return () => { active = false; supabase.removeChannel(channel) }
  }, [user?.id, refresh])
  useEffect(() => {
    let active = true; let stop = () => {}
    getPushState().then(value => { if (active) setPushState(value) }).catch(() => { if (active) setPushState('disabled') })
    listenForPushResponses(() => { if (active) { refresh(); router.push('/(dashboard)/notifications') } }, () => { if (active) { setNotificationsVersion(value => value + 1); refresh() } }).then(cleanup => { if (active) stop = cleanup; else cleanup() }).catch(() => {})
    return () => { active = false; stop() }
  }, [user?.id, refresh, router])
  async function enablePhoneNotifications() { setPushBusy(true); try { const value = await enablePush(); setPushState(value) } finally { setPushBusy(false) } }
  async function disablePhoneNotifications() { setPushBusy(true); try { await unregisterPushDevice(); setPushState('disabled') } finally { setPushBusy(false) } }
  return <Context.Provider value={{ unread, unreadMessages, refresh, notificationsVersion, pushState, pushBusy, enablePhoneNotifications, disablePhoneNotifications }}>{children}</Context.Provider>
}
