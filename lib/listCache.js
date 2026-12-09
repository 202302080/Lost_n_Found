import { supabase } from './supabase'

// Session-only: no private request content is written to disk.
let owner = null
const entries = new Map()
export function setListCacheOwner(userId) {
  if (owner !== userId) { entries.clear(); owner = userId }
}
export function getListCache(userId, key) {
  return owner === userId ? entries.get(key) : undefined
}
export function clearListCache(userId) {
  if (owner === userId) entries.clear()
}
export function putListCache(userId, key, value) {
  if (owner !== userId) return
  entries.delete(key)
  entries.set(key, value)
  while (entries.size > 20) entries.delete(entries.keys().next().value)
}
export async function getListRevision() {
  const { data, error } = await supabase.rpc('get_list_cache_revision')
  if (error) throw error
  if (typeof data !== 'string') throw new Error('List revision unavailable')
  return data
}
export async function getAdminRevision() {
  const { data, error } = await supabase.rpc('get_admin_cache_revision')
  if (error) throw error
  if (typeof data !== 'string') throw new Error('Administrator cache revision unavailable')
  return data
}
