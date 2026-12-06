import { useEffect, useState } from 'react'
import { Text, TextInput, TouchableOpacity } from 'react-native'
import MapSheet from '../MapSheet'
import SheetFormScrollView from '../SheetFormScrollView'
import { ui } from '../AppUI'

// A small keyboard-aware form used for notes, replies, reasons and
// restrictions. The screen owning the sheet performs the RPC.
export default function AdminActionSheet({
  visible, onClose, title, label, placeholder, initialValue = '', maxLength = 1000,
  minLength = 5, submitLabel = 'Save', busy = false, error = '', onSubmit, children,
  hint, footerNote,
}) {
  const [value, setValue] = useState(initialValue)

  useEffect(() => { if (visible) setValue(initialValue) }, [visible, initialValue])

  const close = () => { if (!busy) onClose() }
  const submit = () => {
    if (busy) return
    const text = value.trim()
    if (text.length < minLength) return onSubmit(text, false)
    onSubmit(text, true)
  }

  return <MapSheet visible={visible} onClose={close} title={title} keyboardAware dismissDisabled={busy} confirmDiscard={!busy && !!value.trim() && value.trim() !== initialValue.trim()} maxSheetHeight={640}
    footer={<TouchableOpacity accessibilityRole="button" disabled={busy} onPress={submit} style={[ui.button, busy && { opacity: 0.7 }]}><Text style={ui.buttonText}>{busy ? 'Saving...' : submitLabel}</Text></TouchableOpacity>}>
    <SheetFormScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
      {children}
      <Text style={ui.label}>{label}</Text>
      <TextInput multiline maxLength={maxLength} value={value} onChangeText={setValue} editable={!busy} placeholder={placeholder} accessibilityLabel={label} style={[ui.input, { minHeight: 120, textAlignVertical: 'top' }]} />
      <Text style={[ui.muted, { fontSize: 12, marginTop: 8, textAlign: 'right' }]}>{value.length} / {maxLength}{minLength > 1 ? ` · At least ${minLength} characters` : ''}</Text>
      {!!hint && <Text style={[ui.muted, { fontSize: 12, lineHeight: 18, marginTop: 10 }]}>{hint}</Text>}
      {!!footerNote}
      {!!error && <Text style={[ui.error, { marginTop: 10 }]} accessibilityLiveRegion="polite">{error}</Text>}
    </SheetFormScrollView>
  </MapSheet>
}
