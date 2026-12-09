const assert = require('node:assert/strict')
const fs = require('node:fs')
const babel = require('@babel/core')
function load(file, dependencies = {}) {
  const code = babel.transformSync(fs.readFileSync(file, 'utf8'), { filename: file, plugins: ['@babel/plugin-transform-modules-commonjs'], configFile: false, babelrc: false }).code
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(name => dependencies[name], module, module.exports)
  return module.exports
}
const errors = load('lib/errors.js')
const { pushSetupError } = load('lib/pushSetupErrors.js', { './errors': errors })
const firebase = pushSetupError('token', { message: 'Default FirebaseApp is not initialized in this process. token=secret' }, 'android')
assert.equal(firebase.name, 'PushSetupError')
assert.match(firebase.message, /Firebase configuration/)
assert.doesNotMatch(firebase.message, /secret/)
assert.match(pushSetupError('token', { code: 'ERR_NOTIFICATIONS_NETWORK_ERROR' }, 'android').message, /internet connection/)
assert.match(pushSetupError('registration', { code: 'PGRST202' }, 'android').message, /database.*out of sync/i)
assert.match(pushSetupError('token', { message: 'unknown token=secret' }, 'android').message, /could not register/)
assert.doesNotMatch(pushSetupError('token', { message: 'unknown token=secret' }, 'android').message, /secret/)
console.log('Push setup errors identify Firebase, network and database failures without exposing raw errors.')
