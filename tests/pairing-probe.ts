// Manual check of the real WhatsApp link handshake, using the app's own transport.
// Run: npx tsx tests/pairing-probe.ts [digits]  (default is a made-up number nobody owns)
process.env.DATA_DIR ||= `/tmp/sb-pairing-probe-${Date.now()}`
const { BaileysTransport, withTimeout } = await import('../server/wa.ts')
const phone = process.argv[2] || '999000111222'
const t0 = Date.now()
const log = (m: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${m}`)
let asked = false
const t = new BaileysTransport('probe', {
  onStatus: async (s, e) => {
    log(`status: ${s}${e?.qr ? ' (QR image ready)' : ''}`)
    if (s === 'qr' && !asked) {
      asked = true
      try { log(`pairing code: ${await withTimeout(t.pairingCode(phone), 15_000, 'Pairing code')}`) } catch (err: any) { log(`no code: ${err.message}`) }
      await t.stop(); process.exit(0)
    }
  },
  onMessage: () => {}, onReceipt: () => {}, onReaction: () => {},
})
await t.start()
setTimeout(() => { log('no QR within 40s'); process.exit(1) }, 40_000)
