import { Platform } from 'react-native'
import * as FileSystem from 'expo-file-system/legacy'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { decode } from 'base64-arraybuffer'
import { supabase } from './supabase'

export async function imageUrl(bucket, path) {
  if (!path) return null
  try { const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 3600); if (error) throw error; return data.signedUrl }
  catch (error) { console.warn('Unable to load image:', error?.code || error?.name); return null }
}
// `folder` adds a sub-folder after the owner's id, e.g. the request id for handover proof.
export async function uploadImage(bucket, userId, asset, folder = null) {
  let mime = asset.mimeType || 'image/jpeg'
  const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
  if (!extensions[mime]) throw new Error('Please choose a JPEG, PNG or WebP image.')
  const limit = bucket === 'avatars' ? 5 * 1024 * 1024 : 10 * 1024 * 1024
  if (asset.fileSize && asset.fileSize > limit) throw new Error('The selected image is too large.')
  const readBytes = async uri => Platform.OS === 'web' ? await (await fetch(uri)).arrayBuffer() : decode(await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 }))
  let body
  if (bucket === 'post-images' || bucket === 'handover-proofs') {
    let output
    try {
      const context = ImageManipulator.manipulate(asset.uri)
      let image = await context.renderAsync()
      const longestSide = Math.max(image.width, image.height)
      if (longestSide > 1600) {
        context.resize(image.width >= image.height ? { width: 1600 } : { height: 1600 })
        image = await context.renderAsync()
      }
      const format = mime === 'image/jpeg' ? SaveFormat.JPEG : SaveFormat.PNG
      output = await image.saveAsync({ format, compress: 0.75 })
      body = await readBytes(output.uri)
      const canKeepOriginal = longestSide <= 1600 && asset.fileSize > 0 && asset.fileSize <= limit && body.byteLength >= asset.fileSize
      if (canKeepOriginal) body = await readBytes(asset.uri)
      else mime = format === SaveFormat.JPEG ? 'image/jpeg' : 'image/png'
    } catch {
      throw new Error('Could not prepare the selected photo. Please try another image.')
    } finally {
      if (output?.uri && Platform.OS !== 'web') await FileSystem.deleteAsync(output.uri, { idempotent: true }).catch(() => {})
    }
  } else body = await readBytes(asset.uri)
  if (body.byteLength > limit) throw new Error('The selected image is too large.')
  const path = `${userId}/${folder ? `${folder}/` : ''}${Date.now()}-${Math.random().toString(36).slice(2)}.${extensions[mime]}`
  const { error } = await supabase.storage.from(bucket).upload(path, body, { contentType: mime, upsert: false })
  if (error) throw error
  return path
}
export async function removeImage(bucket, path) {
  if (!path) return true
  try { const { error } = await supabase.storage.from(bucket).remove([path]); if (error) throw error; return true }
  catch (error) { console.warn('Unable to remove unused image:', error?.code || error?.name); return false }
}
const POST_FIELDS = 'id,user_id,type,item,location,location_detail,description,image_path,image_paths,latitude,longitude,status,created_at,updated_at'
// handover: 'in_progress' keeps posts with an accepted request, 'open' keeps
// posts without one. post_handovers is a one-to-one embed (null when none).
export async function listPosts({ type, userId, status, handover, search, from, before, page = 0, pageSize = 20, orderBy = 'created_at', includeCount = false } = {}) {
  const handoverEmbed = handover === 'in_progress' ? 'handover:post_handovers!inner(started_at)' : 'handover:post_handovers(started_at)'
  let query = supabase.from('posts').select(`${POST_FIELDS}, profiles(first_name,last_name,avatar_path), ${handoverEmbed}`, includeCount ? { count: 'exact' } : undefined).order(orderBy === 'updated_at' ? 'updated_at' : 'created_at', { ascending: false }).order('id', { ascending: false })
  if (type) query = query.eq('type', type)
  if (userId) query = query.eq('user_id', userId)
  if (status) query = query.eq('status', status)
  if (handover === 'open') query = query.is('handover', null)
  if (from) query = query.gte('created_at', from)
  if (before) query = query.lt('created_at', before)
  if (search?.trim()) {
    // Every word must occur in at least one searchable field. Quote values for
    // PostgREST and escape LIKE wildcards so punctuation stays literal.
    for (const word of search.trim().split(/\s+/)) {
      const literal = word.replace(/[%_\\]/g, '\\$&')
      const pattern = `"%${literal.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}%"`
      query = query.or(['item', 'description', 'location', 'location_detail'].map(field => `${field}.ilike.${pattern}`).join(','))
    }
  }
  query = query.range(page * pageSize, (page + 1) * pageSize - 1)
  const { data, error, count } = await query
  if (error) throw error
  const posts = await Promise.all(data.map(async post => ({
    ...post,
    handoverInProgress: !!post.handover,
    user: `${post.profiles?.first_name || ''} ${post.profiles?.last_name || ''}`.trim() || 'CVSU user',
    avatar: await imageUrl('avatars', post.profiles?.avatar_path),
    imageUrl: await imageUrl('post-images', post.image_path),
  })))
  return includeCount ? { posts, count } : posts
}
export async function getPost(id) {
  const { data, error } = await supabase.from('posts').select(`${POST_FIELDS}, profiles(first_name,last_name,avatar_path), handover:post_handovers(started_at)`).eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) throw new Error('This post is unavailable or has been removed.')
  const paths = data.image_paths?.length ? data.image_paths : data.image_path ? [data.image_path] : []
  const [imageUrls, posterAvatar] = await Promise.all([Promise.all(paths.map(path => imageUrl('post-images', path))), imageUrl('avatars', data.profiles?.avatar_path)])
  return { ...data, handoverInProgress: !!data.handover, imagePaths: paths, imageUrls, posterAvatar, user: `${data.profiles?.first_name || ''} ${data.profiles?.last_name || ''}`.trim() || 'CVSU user', imageUrl: imageUrls[0] || null }
}
export async function getOwnPostContact(id) {
  const { data, error } = await supabase.rpc('get_own_post_contact', { p_post_id: id }).maybeSingle()
  if (error) throw error
  if (!data) throw new Error('Unable to load your post contact details.')
  return data
}
export async function deletePost(id) {
  const { data, error } = await supabase.from('posts').delete().eq('id', id).select('id,image_path,image_paths').single()
  if (error) throw error
  const paths = data.image_paths?.length ? data.image_paths : data.image_path ? [data.image_path] : []
  await Promise.all(paths.map(path => removeImage('post-images', path)))
}
// The signed-in user's active lost posts with their request state, for the
// pinned section on Home. Filters match the feed so pinned rows obey them too.
export async function listMyLostPosts(userId, { handover, search, from, before } = {}) {
  const posts = await listPosts({ userId, type: 'lost', status: 'active', handover, search, from, before, pageSize: 10 })
  if (!posts.length) return []
  const { data, error } = await supabase.from('post_claims').select('id,post_id,status').eq('poster_id', userId).in('post_id', posts.map(post => post.id)).in('status', ['pending', 'accepted'])
  if (error) throw error
  return posts.map(post => {
    const claims = data.filter(claim => claim.post_id === post.id)
    return { ...post, acceptedClaimId: claims.find(claim => claim.status === 'accepted')?.id || null, pendingCount: claims.filter(claim => claim.status === 'pending').length }
  })
}
