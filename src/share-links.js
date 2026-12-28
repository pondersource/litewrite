/**
 * The addresses of shared notes that are saved in the storage's own format,
 * which has no place for them. They are in a folder of Litewrite, by the address
 * of the note, so that all devices of the person have them.
 */
module.exports = function shareLinks (client, enableCaching) {
  const links = new Map()
  const listeners = []
  let loading
  const nameOf = nativeId => nativeId.replace(/[^A-Za-z0-9-]/g, char => '_' + char.charCodeAt(0).toString(16) + '_')

  client.declareType('shared-note', {
    type: 'object',
    properties: { note: { type: 'string' }, url: { type: 'string' } },
    required: ['note', 'url']
  })

  function put (nativeId, url) {
    if (url) links.set(nativeId, url)
    else links.delete(nativeId)
  }

  client.on('change', ({ origin, oldValue, newValue }) => {
    const { note } = newValue || oldValue || {}
    if (!note || origin === 'window') return
    const url = (newValue && newValue.url) || null
    put(note, url)
    for (const listener of listeners) listener(note, url)
  })

  return {
    /** Only storages with a format of their own need this folder. */
    load () {
      if (!loading) {
        enableCaching()
        loading = client.getAll('', false).then(all => {
          for (const { note, url } of Object.values(all || {})) if (note) put(note, url)
        }).catch(console.error)
      }
      return loading
    },
    get: nativeId => links.get(nativeId),
    async set (nativeId, url) {
      if (url) await client.storeObject('shared-note', nameOf(nativeId), { note: nativeId, url })
      else await client.remove(nameOf(nativeId))
      put(nativeId, url)
    },
    on: listener => listeners.push(listener)
  }
}
