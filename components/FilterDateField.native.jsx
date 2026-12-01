import { useState } from 'react'
import { Modal, Platform, Text, TouchableOpacity, View } from 'react-native'
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker'
import { Ionicons } from '@expo/vector-icons'
import { C, ui } from './AppUI'

const pad = n => String(n).padStart(2, '0')
const formatDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const formatTime = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`
function valueFor(date, time) {
  const now = new Date()
  if (!date) return now
  const [year, month, day] = date.split('-').map(Number)
  const [hours, minutes] = time ? time.split(':').map(Number) : [now.getHours(), now.getMinutes()]
  return new Date(year, month - 1, day, hours, minutes)
}
export default function FilterDateField({ label, date, time, onChange }) {
  const [picker, setPicker] = useState(null)
  const choose = mode => {
    const value = valueFor(date, time)
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({ value, mode, onChange: (event, selected) => { if (event.type === 'set' && selected) onChange(mode === 'date' ? { date: formatDate(selected), time } : { date: date || formatDate(selected), time: formatTime(selected) }) } })
    } else setPicker({ mode, value })
  }
  const display = date ? new Date(...date.split('-').map((v, i) => Number(v) - (i === 1 ? 1 : 0))).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Any date'
  const button = { flex: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 10, borderWidth: 1, borderColor: C.line, borderRadius: 10, backgroundColor: C.bg, justifyContent: 'center' }
  return <View style={{ marginBottom: 10 }}><Text style={{ color: C.text, fontWeight: '600', marginBottom: 6 }}>{label}</Text><View style={[ui.row, { gap: 8 }]}><TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label} date: ${display}`} onPress={() => choose('date')} style={[button, ui.row, { gap: 6 }]}><Ionicons name="calendar-outline" size={17} color={C.muted} /><Text numberOfLines={1} style={{ color: date ? C.text : C.muted, flexShrink: 1 }}>{display}</Text></TouchableOpacity><TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label} time: ${time || 'Any time'}`} onPress={() => choose('time')} style={[button, ui.row, { flex: 0.78, gap: 6 }]}><Ionicons name="time-outline" size={17} color={C.muted} /><Text numberOfLines={1} style={{ color: time ? C.text : C.muted, flexShrink: 1 }}>{time || 'Any time'}</Text></TouchableOpacity>{!!(date || time) && <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Clear ${label} date and time`} onPress={() => onChange({ date: '', time: '' })} style={{ width: 36, height: 44, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="close-circle-outline" size={21} color={C.muted} /></TouchableOpacity>}</View>
    {Platform.OS === 'ios' && picker && <Modal transparent animationType="fade" onRequestClose={() => setPicker(null)}><View style={{ flex: 1, justifyContent: 'center', padding: 20, backgroundColor: '#0005' }}><View style={[ui.card, { padding: 16 }]}><DateTimePicker value={picker.value} mode={picker.mode} display="spinner" onChange={(_, selected) => selected && setPicker(current => ({ ...current, value: selected }))} /><TouchableOpacity style={ui.button} onPress={() => { onChange(picker.mode === 'date' ? { date: formatDate(picker.value), time } : { date: date || formatDate(picker.value), time: formatTime(picker.value) }); setPicker(null) }}><Text style={ui.buttonText}>Done</Text></TouchableOpacity><TouchableOpacity style={[ui.outline, { marginTop: 8 }]} onPress={() => setPicker(null)}><Text>Cancel</Text></TouchableOpacity></View></View></Modal>}
  </View>
}
