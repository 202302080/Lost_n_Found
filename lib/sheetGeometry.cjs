// Measure the modal window before compensating for the part covered by the keyboard.
function sheetGeometry({ windowHeight, frame, insetTop, keyboardTop, keyboardAware, maxSheetHeight = 760 }) {
  const top = Math.max(0, insetTop - (frame?.y || 0)) + 8
  const overlap = keyboardAware && keyboardTop != null && frame ? Math.max(0, frame.y + frame.height - keyboardTop) : 0
  const available = Math.max(0, (frame?.height || windowHeight) - overlap - top)
  return { safeTop: top, overlap, sheetHeight: Math.min(windowHeight * 0.78, maxSheetHeight, available) }
}
module.exports = { sheetGeometry }
