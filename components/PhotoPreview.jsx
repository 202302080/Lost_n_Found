import { footerBottomPadding } from '../lib/safeArea'
import { useEffect, useRef, useState } from 'react'
import { FlatList, Image, Modal, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

export default function PhotoPreview({ photos, index, onClose }) {
  const { width } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const listRef = useRef(null)
  const [current, setCurrent] = useState(index ?? 0)
  useEffect(() => { if (index != null) setCurrent(index) }, [index])
  function move(next) { if (next >= 0 && next < photos.length) { listRef.current?.scrollToIndex({ index: next, animated: true }); setCurrent(next) } }
  return <Modal visible={index != null} animationType="fade" onRequestClose={onClose}>
    <View style={{ flex: 1, backgroundColor: '#151a17', paddingTop: insets.top }}>
      <View style={{ minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 }}><Text accessibilityLiveRegion="polite" accessibilityLabel={`Photo ${current + 1} of ${photos.length}`} style={{ color: 'white', fontSize: 16, fontWeight: '600' }}>{current + 1} / {photos.length}</Text><TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close photo preview" hitSlop={12}><Ionicons name="close" size={27} color="white" /></TouchableOpacity></View>
      {index != null && <FlatList ref={listRef} data={photos} horizontal pagingEnabled showsHorizontalScrollIndicator={false} keyExtractor={(_, i) => String(i)} initialScrollIndex={index} getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })} onMomentumScrollEnd={e => setCurrent(Math.round(e.nativeEvent.contentOffset.x / width))} renderItem={({ item, index: photoIndex }) => <View style={{ width, flex: 1, justifyContent: 'center', alignItems: 'center' }}>{item ? <Image source={{ uri: item }} accessible accessibilityLabel={`Photo ${photoIndex + 1} of ${photos.length}`} resizeMode="contain" style={{ width: '100%', height: '100%' }} /> : <Text style={{ color: 'white' }}>Photo unavailable</Text>}</View>} />}
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 48, paddingTop: 14, paddingBottom: footerBottomPadding(insets.bottom) }}><TouchableOpacity disabled={current === 0} onPress={() => move(current - 1)} accessibilityRole="button" accessibilityLabel="Previous photo" style={{ opacity: current === 0 ? 0.35 : 1, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" color="white" size={26} /></TouchableOpacity><TouchableOpacity disabled={current >= photos.length - 1} onPress={() => move(current + 1)} accessibilityRole="button" accessibilityLabel="Next photo" style={{ opacity: current >= photos.length - 1 ? 0.35 : 1, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-forward" color="white" size={26} /></TouchableOpacity></View>
    </View>
  </Modal>
}
