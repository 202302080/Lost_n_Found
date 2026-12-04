const assert = require('node:assert/strict')
const { sheetGeometry } = require('../lib/sheetGeometry.cjs')

function check(frame, keyboardTop) {
  const result = sheetGeometry({ windowHeight: 800, frame, insetTop: 24, keyboardTop, keyboardAware: true })
  const bottom = frame.y + frame.height - result.overlap
  const top = bottom - result.sheetHeight
  assert.ok(top >= 32, 'sheet must remain below the status bar')
  if (keyboardTop != null) assert.ok(bottom <= keyboardTop, 'footer must not overlap the keyboard')
  return result
}

assert.equal(check({ y: 0, height: 800 }, null).overlap, 0)
assert.equal(check({ y: 0, height: 800 }, 500).overlap, 300)
assert.equal(check({ y: 0, height: 500 }, 500).overlap, 0)
assert.equal(check({ y: 24, height: 476 }, 500).overlap, 0)
assert.equal(check({ y: 24, height: 776 }, 500).overlap, 300)
console.log('Sheet geometry keeps the header and footer clear for resized and overlaid keyboards.')
