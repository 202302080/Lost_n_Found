import { createContext, useEffect, useState } from 'react'
import { Alert } from 'react-native'
import { supabase } from '../lib/supabase'
import { imageUrl } from '../lib/data'
import { normalizeCvsuEmail } from '../lib/signup-validation'

export const UserContext = createContext()
export function UserProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [postsVersion, setPostsVersion] = useState(0)
  useEffect(() => {
    let active = true
    let revision = 0
    async function loadUser(session) {
      const current = ++revision
      if (!session?.user) { if (active) { setUser(null); setLoading(false) }; return }
      const { data, error } = await supabase.from('profiles').select('*').eq('id', session.user.id).single()
      const picture = data?.avatar_path ? await imageUrl('avatars', data.avatar_path) : null
      if (!active || current !== revision) return
      if (error) { console.error('Could not load profile:', error.message); setUser(null) }
      else setUser({ id: session.user.id, email: session.user.email, firstName: data.first_name, lastName: data.last_name, profilePic: picture, avatarPath: data.avatar_path })
      setLoading(false)
    }
    supabase.auth.getSession().then(({ data }) => loadUser(data.session)).catch(() => { if (active) setLoading(false) })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'TOKEN_REFRESHED') return
      revision++
      if (active) setLoading(true)
      setTimeout(() => loadUser(session), 0)
    })
    return () => { active = false; subscription.unsubscribe() }
  }, [])
  async function login(email, password) {
    setLoading(true)
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
      if (error) throw error
      return true
    } catch (error) {
      setLoading(false)
      throw error
    }
  }
  async function register(email, password, firstName, lastName) {
    const normalized = normalizeCvsuEmail(email)
    const { data, error } = await supabase.auth.signUp({ email: normalized, password, options: { data: { first_name: firstName.trim(), last_name: lastName.trim() } } })
    if (error) throw error
    if (data.session) { await supabase.auth.signOut(); throw new Error('Email confirmation is not enabled in Supabase. Contact the administrator.') }
  }
  async function logout() {
    const { error } = await supabase.auth.signOut()
    if (error) Alert.alert('Logout failed', error.message)
  }
  function updateUser(changes) { setUser(prev => prev ? { ...prev, ...changes } : prev) }
  return <UserContext.Provider value={{ user, loading, login, register, logout, updateUser, postsVersion, notifyPostsChanged: () => setPostsVersion(v => v + 1) }}>{children}</UserContext.Provider>
}
