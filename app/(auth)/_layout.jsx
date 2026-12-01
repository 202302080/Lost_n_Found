import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useReduceMotion } from '../../components/MotionUI'


export default function Authlayout() {
  const reduceMotion = useReduceMotion()
  return (
    <>
    <StatusBar style="auto" />
    <Stack 
        initialRouteName="index"
        screenOptions={{ headerShown: false, animation: reduceMotion ? 'none' : 'fade', animationDuration: 180 }}
    />

    </>
  )
}
