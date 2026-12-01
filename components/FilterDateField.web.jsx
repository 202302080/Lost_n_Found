import { createElement } from 'react'
import { Text, View } from 'react-native'
import { C, ui } from './AppUI'
export default function FilterDateField({ label, date, time, onChange }) {
  const style = { flex: 1, minWidth: 0, height: 44, border: `1px solid ${C.line}`, borderRadius: 10, padding: '0 10px', background: C.bg, color: C.text, fontSize: 14 }
  return <View style={{ marginBottom: 10 }}><Text style={{ color: C.text, fontWeight: '600', marginBottom: 6 }}>{label}</Text><View style={[ui.row, { gap: 8 }]}>{createElement('input', { type: 'date', value: date, 'aria-label': `${label} date`, style, onChange: e => onChange({ date: e.target.value, time: e.target.value ? time : '' }) })}{createElement('input', { type: 'time', value: time, 'aria-label': `${label} time`, style, disabled: !date, onChange: e => onChange({ date, time: e.target.value }) })}</View></View>
}
