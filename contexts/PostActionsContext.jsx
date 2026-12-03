import { createContext, useContext, useState } from 'react'

const PostActionsContext = createContext(null)

export function PostActionsProvider({ children }) {
  const [postActionsVisible, setPostActionsVisible] = useState(false)
  return <PostActionsContext.Provider value={{ postActionsVisible, setPostActionsVisible }}>{children}</PostActionsContext.Provider>
}

export function usePostActions() {
  return useContext(PostActionsContext)
}
