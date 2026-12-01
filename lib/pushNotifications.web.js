export async function getPushState() { return 'unsupported' }
export async function enablePush() { throw new Error('Phone notifications are available in the mobile app.') }
export async function unregisterPushDevice() {}
export async function listenForPushResponses() { return () => {} }
