(function installAferiaCrypto(root) {
  const ITERATIONS = 600_000

  function encodeBase64Url(bytes) {
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  }

  function decodeBase64Url(value) {
    const normalized = value.replaceAll('-', '+').replaceAll('_', '/')
    const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4))
    return Uint8Array.from(binary, (character) => character.charCodeAt(0))
  }

  root.AferiaCrypto = Object.freeze({
    iterations: ITERATIONS,
    newSalt() {
      return encodeBase64Url(crypto.getRandomValues(new Uint8Array(16)))
    },
    async deriveVerifier(password, salt) {
      const key = await crypto.subtle.importKey(
        'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'],
      )
      const bits = await crypto.subtle.deriveBits({
        name: 'PBKDF2', salt: decodeBase64Url(salt), iterations: ITERATIONS, hash: 'SHA-256',
      }, key, 256)
      return encodeBase64Url(new Uint8Array(bits))
    },
  })
})(typeof window === 'undefined' ? globalThis : window)
