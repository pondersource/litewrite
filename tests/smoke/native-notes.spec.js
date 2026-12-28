const { test, expect } = require('@playwright/test')
const { notesSession } = require('@pondersource/notes-module/session')
const nativeNotes = require('../../src/native-notes')

const POD = 'https://pod.example/'
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/** A Solid Pod in memory. */
function pod () {
  const files = new Map()
  const writes = []
  let version = 0
  async function fetch (address, { method = 'GET', headers = {}, body } = {}) {
    const url = String(address)
    const file = files.get(url)
    const answer = (status, text = null, etag) => new Response(text, { status, headers: { 'Content-Type': 'text/turtle', ...(etag && { ETag: etag }) } })
    const given = new Headers(headers)
    if (method !== 'GET') writes.push(method + ' ' + url)
    if (given.has('If-Match') && given.get('If-Match') !== file?.etag) return answer(412)
    if (given.get('If-None-Match') === '*' && file) return answer(412)
    if (method === 'GET' && url.endsWith('/')) {
      const children = [...files.keys()].filter(key => key.startsWith(url) && !key.slice(url.length).includes('/'))
      return children.length ? answer(200, children.map(key => `<${url}> <http://www.w3.org/ns/ldp#contains> <${key}> .`).join('\n')) : answer(404)
    }
    if (method === 'PUT') {
      files.set(url, { text: body, etag: `"${++version}"` })
      return answer(201, null, files.get(url).etag)
    }
    if (!file) return answer(404)
    if (method === 'DELETE') files.delete(url)
    return method === 'DELETE' ? answer(204) : answer(200, file.text, file.etag)
  }
  return { files, writes, fetch }
}

/** The JSON notes, as @pondersource/notes-module gives them. */
function jsonNotes (start = {}) {
  const all = new Map(Object.entries(start))
  const listeners = []
  const emit = event => listeners.forEach(listener => listener(event))
  const read = id => all.has(id) ? { '@context': 'text', ...all.get(id), id } : undefined
  return {
    all,
    emit,
    get: async id => read(id),
    getAll: async () => Object.fromEntries([...all.keys()].map(id => [id, read(id)])),
    set: async (id, note) => { all.set(id, note) },
    update: async (id, fields) => { all.set(id, { ...all.get(id), ...fields }) },
    async remove (id) {
      const oldValue = read(id)
      all.delete(id)
      if (oldValue) emit({ id, origin: 'window', oldValue })
    },
    on: (type, listener) => listeners.push(listener)
  }
}

function keep () {
  const entries = new Map()
  const copy = value => value && structuredClone(value)
  return {
    all: async () => [...entries.values()].map(copy),
    get: async id => copy(entries.get(id)),
    async change (id, update) {
      const next = update(copy(entries.get(id)))
      if (next) entries.set(id, copy(next))
      else entries.delete(id)
      return copy(next)
    }
  }
}

/** One device with the parts of Litewrite that the notes are shown with. */
async function device ({ server = pod(), json = jsonNotes(), backend = 'solid', links = new Map(), memory = keep(), store = new Map() } = {}) {
  const shown = new Map()
  const attributes = values => ({
    get: name => values[name],
    set: changes => Object.assign(values, changes),
    values
  })
  const litewrite = {
    doc: {},
    open (id) { litewrite.doc = { id: shown.has(id) ? id : [...shown.keys()][0] } },
    docs: {
      get: id => shown.get(id),
      add: values => shown.set(values.id, attributes(values)),
      set: ([values]) => shown.get(values.id)?.set(values),
      remove: id => shown.delete(id),
      trigger () {}
    }
  }
  const local = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: key => store.delete(key)
  }
  const remoteStorage = {
    backend,
    connected: true,
    on () {},
    removeEventListener () {},
    solid: {
      getPodURL: () => POD,
      getSession: () => ({ info: { isLoggedIn: true, webId: POD + 'profile#me' }, fetch: server.fetch })
    }
  }
  let session, status
  const notes = nativeNotes({
    litewrite,
    notes: json,
    links: {
      load: async () => {},
      get: id => links.get(id),
      set: async (id, url) => url ? links.set(id, url) : links.delete(id),
      on () {}
    },
    openSession: options => {
      session = notesSession(remoteStorage, { ...options, storage: local, keepFor: () => memory })
      return session
    },
    device: local,
    onStatus: value => { status = value },
    pause: 200
  })
  await session.ready
  const start = async () => {
    for (const note of Object.values(await notes.getAll())) shown.set(note.id, attributes(note))
    await notes.start()
  }
  await start()
  notes.on('change', event => {
    if (event.origin !== 'window' && !event.newValue) shown.delete(event.id)
  })
  return {
    notes,
    json,
    server,
    links,
    session,
    litewrite,
    shown,
    status: () => status,
    texts: () => [...shown.values()].map(doc => doc.get('content')).sort(),
    // As the editor and the collection do.
    type (id, content) {
      const values = { id, title: content, content, lastEdited: Date.now(), cursorPos: content.length, public: shown.get(id)?.get('public') || null }
      if (shown.has(id)) shown.get(id).set(values)
      else shown.set(id, attributes(values))
      litewrite.doc = { id }
      return notes.set(id, values)
    },
    async sync () {
      await session.sync()
      await notes.refresh()
    }
  }
}

const old = (content, more) => ({ title: content, content, lastEdited: 1700000000000, created: '2023-11-14T22:13:20.000Z', ...more })

test('saves a new note in the format of the storage, without a request for each keystroke', async () => {
  const one = await device()
  const id = 'aaaa'
  await one.type(id, '')
  expect(await one.session.current.list()).toEqual([])
  for (const text of ['H', 'He', 'Hel', 'Hell', 'Hello']) one.type(id, text)
  await one.notes.set(id, one.shown.get(id).values)
  await one.sync()
  expect(one.server.writes.filter(write => write.includes('/notes/'))).toHaveLength(1)
  expect(one.json.all.size).toBe(0)
  expect(one.texts()).toEqual(['Hello'])

  // The id and the cursor are those of this device.
  const again = (await one.notes.getAll())[id]
  expect(again).toMatchObject({ content: 'Hello', title: 'Hello', cursorPos: 5 })

  const two = await device({ server: one.server })
  expect(two.texts()).toEqual(['Hello'])
  await one.notes.remove(id)
  await one.sync()
  await two.sync()
  expect(two.texts()).toEqual([])
})

test('keeps saving JSON on a storage without a format of its own', async () => {
  const one = await device({ backend: 'remotestorage', json: jsonNotes({ a: old('Old') }) })
  await one.type('a', 'Old, edited')
  await one.type('b', 'New')
  expect([...one.json.all.values()].map(note => note.content)).toEqual(['Old, edited', 'New'])
  expect(one.server.writes).toEqual([])
  expect(one.status()).toMatchObject({ movable: 0, unsent: 0 })
})

test('shows an edit from elsewhere, but never over text that was just typed', async () => {
  const one = await device()
  await one.type('a', 'Shared')
  await one.sync()
  const two = await device({ server: one.server })
  const [other] = two.shown.keys()
  await two.type(other, 'Shared, from two')
  await two.sync()

  // Typed a moment ago: not yet.
  one.litewrite.doc = { id: 'a' }
  await one.type('a', 'Shared!')
  await one.type('a', 'Shared')
  await one.session.sync()
  await one.notes.refresh()
  expect(one.shown.get('a').get('content')).toBe('Shared')
  await expect.poll(() => one.shown.get('a').get('content')).toBe('Shared, from two')

  // Typed before the edit was on the page: both stay.
  await two.type(other, 'Second edit of two')
  await two.sync()
  await one.type('a', 'Shared, from two.')
  await one.type('a', 'Shared, from two')
  await one.session.sync()
  await one.type('a', 'Shared, from two and one')
  await one.sync()
  await expect.poll(() => one.texts()).toEqual(['Second edit of two', 'Shared, from two and one'])
})

test('two tabs do not make copies of a note', async () => {
  const shared = { server: pod(), memory: keep(), store: new Map() }
  const one = await device(shared)
  const two = await device(shared)
  await one.type('a', 'Text')
  await two.notes.refresh()
  expect(two.texts()).toEqual(['Text'])
  await one.type('a', 'Text 1')
  // The collection saves what it was given, while the other tab goes on.
  await two.notes.set('a', two.shown.get('a').values)
  await two.notes.refresh()
  await one.sync()
  await two.sync()
  expect(one.texts()).toEqual(['Text 1'])
  expect(two.texts()).toEqual(['Text 1'])
})

test('keeps what kind of text a note of another app is', async () => {
  const one = await device()
  await one.session.current.create({ content: '<p>Rich</p>', mimeType: 'text/html' })
  await one.sync()
  const [id] = one.shown.keys()
  await one.type(id, '<p>Richer</p>')
  await one.sync()
  const [{ record }] = await one.session.current.list()
  expect(record).toMatchObject({ content: '<p>Richer</p>', mimeType: 'text/html' })
})

test('lists notes without a date, and leaves notes without text alone', async () => {
  const server = pod()
  const note = text => ({ text: `<#it> a <http://schema.org/TextDigitalDocument>; <http://schema.org/text> "${text}"; <http://schema.org/headline> "Plan" .`, etag: '"0"' })
  server.files.set(POD + 'notes/1.ttl', note('Steps'))
  server.files.set(POD + 'notes/2.ttl', note(''))
  const one = await device({ server })
  expect([...one.shown.values()].map(doc => doc.values)).toEqual([
    { id: expect.any(String), title: 'Plan', content: 'Steps', lastEdited: null, cursorPos: 0, public: null }
  ])
  expect(server.files.size).toBe(2)
})

test('brings a note back with its text if the storage does not delete it', async () => {
  const server = pod()
  const { fetch } = server
  server.fetch = async (url, init = {}) => init.method === 'DELETE' ? new Response(null, { status: 403 }) : fetch(url, init)
  const one = await device({ server })
  await one.type('a', 'Precious')
  await one.sync()
  one.type('a', '')
  one.shown.delete('a')
  await one.notes.remove('a')
  await one.sync()
  expect(one.texts()).toEqual(['Precious'])
  expect(one.status()).toMatchObject({ refused: [], undeleted: [expect.stringContaining('403')] })
})

test('moves older notes when asked, and only removes what was saved complete', async () => {
  const link = 'https://storage.example/public/documents/notes/shared/1'
  const json = jsonNotes({
    a: old('First', { public: link, cursorPos: 3 }),
    b: old('Second', { isLocked: true })
  })
  const one = await device({ json })
  expect(one.status()).toMatchObject({ connected: true, movable: 2 })
  await one.type('a', 'First, edited')
  expect(json.all.get('a').content).toBe('First, edited')

  expect(await one.notes.move()).toBe(1)
  expect([...json.all.keys()]).toEqual(['b'])
  expect(json.all.get('b')).toEqual(old('Second', { isLocked: true }))
  expect(one.status().movable).toBe(0)
  // The open note is still the same one.
  expect(one.litewrite.doc.id).toBe('a')
  expect(one.texts()).toEqual(['First, edited', 'Second'])
  await one.type('a', 'First, edited again')
  await one.sync()

  // The share link is there on another device too.
  const two = await device({ server: one.server, links: one.links, json })
  const moved = [...two.shown.values()].find(doc => doc.get('content') === 'First, edited again')
  expect(moved.get('public')).toBe(link)
  expect(two.texts()).toEqual(['First, edited again', 'Second'])
})

test('follows a move by another device, also with an edit that was not sent yet', async () => {
  const start = { a: old('First'), b: old('Second') }
  const server = pod()
  const one = await device({ server, json: jsonNotes(start) })
  const two = await device({ server, json: jsonNotes(start) })
  await two.type('b', 'Second, offline')
  two.litewrite.doc = { id: 'a' }
  await one.notes.move()

  const [a, b] = ['a', 'b'].map(id => ({ ...two.json.all.get(id), id }))
  two.json.all.clear()
  two.json.emit({ id: 'a', origin: 'remote', oldValue: a })
  two.json.emit({ id: 'b', origin: 'conflict', oldValue: b, lastCommonValue: { ...b, content: 'Second' } })
  await expect.poll(() => two.texts()).toEqual(['First', 'Second', 'Second, offline'])
  await wait(100)
  expect(two.shown.get(two.litewrite.doc.id).get('content')).toBe('First')
})

test('passes on a conflict in an older note that was not moved', async () => {
  const one = await device({ json: jsonNotes({ a: old('Plan') }) })
  const events = []
  one.notes.on('change', event => events.push(event))
  await one.type('a', 'My plan')
  const conflict = { id: 'a', origin: 'conflict', oldValue: { id: 'a', ...old('My plan') }, newValue: { id: 'a', ...old('Their plan') } }
  one.json.emit(conflict)
  expect(events).toEqual([conflict])
})
