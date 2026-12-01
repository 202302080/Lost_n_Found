import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useRouter } from 'expo-router'
import { useUser } from '../hooks/useUser'
import { supabase } from '../lib/supabase'
import { enablePush, getPushState, listenForPushResponses, unregisterPushDevice } from '../lib/pushNotifications'

const Context = createContext(null)
export function useNotifications() { return useContext(Context) }
export function NotificationsProvider({ children }) {
  const { user } = useUser(); const router = useRouter(); const [unread, setUnread] = useState(null); const [pushState, setPushState] = useState('checking'); const [pushBusy, setPushBusy] = useState(false)
  const revision = useRef(0)
  const refresh = useCallback(async () => {
    if (!user?.id) return
    const current = ++revision.current
    const { count, error } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('recipient_id', user.id).is('read_at', null)
    if (current === revision.current) setUnread(error ? null : count || 0)
  }, [user?.id])
  useEffect(() => {
    if (!user?.id) return
    refresh()
    const timer = setInterval(() => { if (AppState.currentState === 'active') refresh() }, 30000)
    const state = AppState.addEventListener('change', value => { if (value === 'active') refresh() })
    return () => { revision.current += 1; clearInterval(timer); state.remove() }
  }, [user?.id, refresh])
  useEffect(() => {
    let active = true; let stop = () => {}
    getPushState().then(value => { if (active) setPushState(value) }).catch(() => { if (active) setPushState('disabled') })
    listenForPushResponses(() => { if (active) { refresh(); router.push('/(dashboard)/notifications') } }).then(cleanup => { if (active) stop = cleanup; else cleanup() }).catch(() => {})
    return () => { active = false; stop() }
  }, [user?.id, refresh, router])
  async function enablePhoneNotifications() { setPushBusy(true); try { const value = await enablePush(); setPushState(value) } finally { setPushBusy(false) } }
  async function disablePhoneNotifications() { setPushBusy(true); try { await unregisterPushDevice(); setPushState('disabled') } finally { setPushBusy(false) } }
  return <Context.Provider value={{ unread, refresh, pushState, pushBusy, enablePhoneNotifications, disablePhoneNotifications }}>{children}</Context.Provider>
}
