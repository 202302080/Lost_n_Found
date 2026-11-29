import React, { useState, useCallback, useEffect } from 'react'
import { StyleSheet } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'

import ThemedView from '../../components/ThemedView'
import FeedHeader from '../../components/FeedHeader'
import PostList from '../../components/PostList'
import { formatPost } from '../../components/PostCard'
import { listPosts } from '../../lib/data'
import { useUser } from '../../hooks/useUser'

// Home feed: every post. LOST / FOUND open the Lost & Found screens.
const Home = () => {
    const router = useRouter()
    const { postsVersion } = useUser()
    const [posts, setPosts] = useState(null) // null = not loaded yet
    const [error, setError] = useState(null)

    const fetchPosts = useCallback(async () => {
        try {
            setPosts((await listPosts()).map(formatPost))
            setError(null)
        } catch (err) {
            console.error('Error fetching posts:', err.message)
            setError('Could not load posts. Pull down to try again.')
            setPosts(prev => prev || [])
        }
    }, [])
    useEffect(() => { if (postsVersion) fetchPosts() }, [postsVersion, fetchPosts])

    // Runs when the screen first opens and every time it regains focus
    useFocusEffect(
        useCallback(() => {
            fetchPosts()
        }, [fetchPosts])
    )

    return (
        <ThemedView style={styles.container}>
            {/* Both tabs open the same Lost & Found screen; `type` says which list to show.
                (Navigating to the hidden "found" tab directly opened Lost instead.) */}
            <FeedHeader onSelect={(t) => router.push({ pathname: '/(lost&found)/lost', params: { type: t } })} />
            <PostList
                posts={posts}
                loading={posts === null}
                emptyText={error || 'No posts yet'}
                onRefresh={fetchPosts}
                onDeleted={fetchPosts}
            />
        </ThemedView>
    )
}

export default Home

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#f4f4f6' },
})
