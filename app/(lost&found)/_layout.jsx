import React, { useState } from 'react'
import { TouchableOpacity, ActivityIndicator } from 'react-native'
import { Tabs, Redirect } from "expo-router"
import { useRouter } from "expo-router"
import { useColorScheme } from "react-native"
import { colors }  from "../../constants/colors"
import { Ionicons } from "@expo/vector-icons"

import CreatePostModal from '../../components/CreatePostModal'
import { useUser } from '../../hooks/useUser'

const LostFoundLayout = () => {
    const { user, loading } = useUser()
    const [createModalVisible, setCreateModalVisible] = useState(false);
    const router = useRouter()

    const colorScheme = useColorScheme()
    const theme = colors[colorScheme] ?? colors.light

  if (loading) return <ActivityIndicator style={{ flex: 1 }} />
  if (!user) return <Redirect href="/login" />

  return (
    <>
        <Tabs
            screenOptions={{ 
                headerShown: false, 
                tabBarStyle: { 
                    backgroundColor: theme.navBackground, 
                    borderTopColor: theme.navBorder,
                    paddingTop: 5,
                    height: 60
                },
                tabBarActiveTintColor: theme.iconColorFocused,
                tabBarInactiveTintColor: theme.iconColor
            }}
        >
            <Tabs.Screen 
                name="lost" 
                options={{ 
                    title: 'Home', 
                    tabBarIcon: ({ focused }) => (
                        <Ionicons 
                            size ={24}
                            name={focused ? 'home' : 'home-outline'}
                            color= {focused ? theme.iconColorFocused : theme.iconColor}
                        />
                    ),
                    tabBarButton: (props) => (
                        <TouchableOpacity
                            style={props?.style}
                            accessibilityLabel={props?.accessibilityLabel}
                            onPress={() => router.replace('/(dashboard)/feed')}
                        >
                            {props?.children}
                        </TouchableOpacity>
                    )
                }}
            />

            <Tabs.Screen 
                name="create" 
                options={{ 
                    title: 'Create', 
                    tabBarIcon: ({ focused }) => (
                        <Ionicons
                            size ={24}
                            name={focused ? 'add-circle' :'add-circle-outline'}
                            color={focused ? theme.iconColorFocused : theme.iconColor}
                        />
                    ),
                    tabBarButton: (props) => (
                        <TouchableOpacity
                            style={props?.style}
                            accessibilityLabel={props?.accessibilityLabel}
                            onPress={() => setCreateModalVisible(true)}
                        >
                            {props?.children}
                        </TouchableOpacity>
                    )
                }}
            />

            <Tabs.Screen 
                name="profile" 
                options={{ 
                    title: 'Profile', 
                    tabBarIcon: ({focused}) => (
                        <Ionicons
                            size ={24}
                            name={focused ? 'person' : 'person-outline'}
                            color={focused ? theme.iconColorFocused : theme.iconColor}
                        />
                    ) 
                }}
            />

            <Tabs.Screen 
                name="found" 
                options={{ 
                    href: null,
                    title: 'Found'
                }}
            />
        </Tabs>

        <CreatePostModal 
            visible={createModalVisible} 
            onClose={() => setCreateModalVisible(false)} 
        />
    </>
  )
}

export default LostFoundLayout
