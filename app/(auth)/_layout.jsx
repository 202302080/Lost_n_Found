import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'


export default function Authlayout() {
  return (
    <>
    <StatusBar style="auto" />
    <Stack 
        initialRouteName="index"
        screenOptions={{ headerShown: false, animation: "none" }}
    />

    </>
  )
}
