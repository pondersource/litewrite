const _ = require('underscore')
const { titleOf } = require('@pondersource/notes-module')
const sharedNotes = require('./shared-notes')

const PREFIX = 'litewrite:note:'
// A change from elsewhere is not shown until the person paused this long.
const PAUSE = 1500

const isBlank = content => !content.trim()
// The ids end up in selectors and in the address of the page.
const encode = id => 'n' + id.replace(/[^A-Za-z0-9-]/g, char => '_' + char.charCodeAt(0).toString(16) + '_')

/**
 * All notes for the collection: the JSON documents of `notes`, and on Solid,
 * LWS, NextGraph and Atomic also the records of `session`, in the format of the
 * storage itself. New notes go there. A note is saved where it came from until
 * `move` moves it.
 *
 * What the format has no place for is kept apart: the position of the cursor on
 * this device in `device`, and the address of a shared note in `links`.
 */
module.exports = function nativeNotes ({ litewrite, notes, links, openSession, device, onStatus = () => {}, pause = PAUSE }) {
  const json = sharedNotes(notes)
  // The notes in the storage's own format, by the id that the page uses.
  const known = new Map()
  const tails = new Map()
  const waiting = new Map()
  const removing = new Set()
  const refused = new Set()
  const failed = new Set()
  let status = { connected: false }
  let started = false
  let shown, refreshing, again, timer
  let changes = 0
  let arriving = 0

  const session = openSession({
    // What this page did itself is on the page already. Another tab counts as the storage.
    onChange: ({ origin }) => { if (origin === 'storage') refresh() },
    onStatus: current => {
      status = current
      refresh()
    }
  })

  function details (sessionId) {
    try {
      return JSON.parse(device.getItem(PREFIX + sessionId)) || undefined
    } catch {}
  }

  function keepDetails (note, values) {
    try {
      device.setItem(PREFIX + note.sessionId, JSON.stringify({ id: note.id, ...details(note.sessionId), ...values }))
    } catch {} // The note itself does not depend on it.
  }

  const bySession = sessionId => [...known.values()].find(note => note.sessionId === sessionId)
  const isOpen = id => litewrite.doc.id === id
  const isTyping = note => isOpen(note.id) && Date.now() - note.typed < pause

  /** Runs what happens to one note one by one. */
  function inOrder (id, task) {
    const result = (tails.get(id) || Promise.resolve()).then(task)
    const tail = result.catch(() => {}).then(() => {
      if (tails.get(id) === tail) tails.delete(id)
    })
    tails.set(id, tail)
    return result
  }

  function remember (id, { id: sessionId, nativeId, record }, records) {
    const note = { id, sessionId, nativeId, records, stored: record.content, title: record.title, typed: 0 }
    known.set(id, note)
    return note
  }

  function asDoc (note, { record, unsent }) {
    const { lastEdited, cursorPos } = details(note.sessionId) || {}
    return {
      id: note.id,
      // The title follows the text when it is sent.
      title: (!unsent && record.title) || titleOf(record.content),
      content: record.content,
      // Atomic has no place for the date of the last edit.
      lastEdited: record.lastEdited || lastEdited || null,
      cursorPos: cursorPos || 0,
      public: links.get(note.nativeId) || null
    }
  }

  function updateDoc (id, values) {
    litewrite.docs.set([{ id, ...values }], { add: false, remove: false })
    litewrite.docs.trigger('remoteUpdate', id)
  }

  function removeDoc (id, next) {
    const wasOpen = isOpen(id)
    if (wasOpen && next) litewrite.open(next)
    // With these options Litewrite does not open another note.
    litewrite.docs.remove(id, { success: true, error: true })
    if (wasOpen && !next) litewrite.open()
  }

  /** A record that the page does not have yet. */
  async function appear (entry, records) {
    const saved = details(entry.id)
    // Notes without text that other apps made: Litewrite would delete them.
    if (isBlank(entry.record.content) && !saved) return
    let id = saved ? saved.id : encode(entry.id)
    if (known.has(id) || (litewrite.docs.get(id) && await notes.get(id, false))) id = encode(entry.id)
    if (bySession(entry.id) || known.has(id)) return
    const doc = asDoc(remember(id, entry, records), entry)
    const present = litewrite.docs.get(id)
    if (!present) litewrite.docs.add(doc)
    // Another tab moved it.
    else if (present.get('content') !== doc.content) updateDoc(id, doc)
  }

  async function compare () {
    const records = session.current
    if (records !== shown) {
      for (const note of [...known.values()]) {
        forget(note)
        if (litewrite.docs.get(note.id)) removeDoc(note.id)
      }
      shown = records
      if (records) await links.load()
    }
    if (!records) return
    const before = changes
    const entries = await records.list()
    // The list may be older than what was typed since.
    if (before !== changes || records !== session.current) return later(100)

    for (const entry of entries) {
      const note = bySession(entry.id)
      if (!note) {
        // Its creation is not finished on this page.
        if (arriving && entry.id.startsWith('new:') && !details(entry.id)) later(1000)
        else await appear(entry, records)
        continue
      }
      note.nativeId = entry.nativeId
      if (tails.has(note.id)) {
        later(100)
        continue
      }
      const { content, title } = entry.record
      const doc = litewrite.docs.get(note.id)
      if (content !== note.stored) {
        if (isTyping(note)) {
          later(pause)
          continue
        }
        note.stored = content
        if (!entry.record.lastEdited) keepDetails(note, { lastEdited: Date.now() })
        if (doc) updateDoc(note.id, _.omit(asDoc(note, entry), 'cursorPos'))
      } else if (title !== note.title && doc && !isOpen(note.id) && !entry.unsent) doc.set({ title })
      note.title = title
      // After a conflict the note has a new address.
      const link = doc && doc.get('public')
      if (link && note.nativeId && !links.get(note.nativeId)) await links.set(note.nativeId, link)
    }

    for (const note of [...known.values()]) {
      if (entries.some(entry => entry.id === note.sessionId) || tails.has(note.id)) continue
      if (isTyping(note)) {
        later(pause)
        continue
      }
      forget(note)
      if (litewrite.docs.get(note.id)) removeDoc(note.id)
    }
  }

  function later (delay) {
    clearTimeout(timer)
    timer = setTimeout(refresh, delay)
  }

  const refreshSoon = () => later(0)

  /** Shows what changed in the records, wherever it was changed. */
  function refresh () {
    if (!started) return Promise.resolve()
    again = true
    refreshing ||= (async () => {
      try {
        while (again) {
          again = false
          await compare()
        }
      } catch (error) {
        console.error(error)
      } finally {
        refreshing = undefined
      }
      await report()
    })()
    return refreshing
  }

  function forget (note) {
    known.delete(note.id)
    try {
      device.removeItem(PREFIX + note.sessionId)
    } catch {}
  }

  /** The JSON notes that `move` can move. */
  async function movable () {
    // Every JSON note has the date of its last edit, and Atomic has no published property for that yet.
    if (!session.current || session.backend === 'atomic') return []
    return _.values(await notes.getAll(false))
      .filter(note => !isBlank(note.content) && !refused.has(note.id))
  }

  async function report () {
    const records = session.current
    const entries = records ? await records.list() : []
    onStatus({
      ...status,
      connected: Boolean(records && status.connected),
      unsent: records ? await records.unsent() : 0,
      refused: entries.filter(entry => entry.error && entry.unsent).map(entry => entry.error),
      undeleted: entries.filter(entry => entry.error && !entry.unsent).map(entry => entry.error),
      failed: failed.size,
      movable: (await movable()).length
    })
  }
  const reportSoon = _.debounce(() => { if (started) report() }, 300)

  function changed () {
    changes++
    reportSoon()
  }

  async function write (id, doc) {
    const { content, lastEdited, cursorPos } = doc
    const note = known.get(id)
    if (!note) {
      const records = session.current
      if (!records || await notes.get(id, false)) return json.set(id, doc)
      if (isBlank(content)) return
      arriving++
      try {
        const sessionId = await records.create({ content, created: new Date(lastEdited).toISOString(), lastEdited })
        const created = remember(id, { id: sessionId, record: { content, title: titleOf(content) } }, records)
        created.typed = Date.now()
        keepDetails(created, { lastEdited, cursorPos })
      } finally {
        arriving--
      }
      return changed()
    }

    // The collection also saves what `refresh` showed. That is not an edit, and
    // the record can be newer by now.
    const isEdit = content !== note.stored
    const current = await note.records.get(note.sessionId)
    if (!current) {
      if (!isEdit) return refreshSoon()
      // Deleted elsewhere, or disconnected. The text here is newer.
      forget(note)
      return write(id, doc)
    }
    if (isEdit && content !== current.content) {
      // Changed elsewhere, while this page still showed the text from before.
      if (current.content !== note.stored && !isBlank(current.content)) {
        await note.records.create(current)
        refreshSoon()
      }
      await note.records.update(note.sessionId, { content, lastEdited })
      keepDetails(note, { lastEdited, cursorPos })
      changed()
    }
    if (isEdit) note.stored = content
    if (note.nativeId && (doc.public || null) !== (links.get(note.nativeId) || null)) await links.set(note.nativeId, doc.public)
  }

  async function erase (id) {
    const note = known.get(id)
    if (!note) {
      if (session.current) removing.add(id)
      return json.remove(id)
    }
    const current = await note.records.get(note.sessionId)
    if (current && current.content !== note.stored && !isBlank(current.content)) {
      forget(note)
      return refreshSoon()
    }
    // Litewrite empties a note before it deletes it. If the storage refuses to
    // delete it, it has to come back with its text.
    const entry = (await note.records.list()).find(entry => entry.id === note.sessionId)
    if (entry && entry.nativeId && entry.unsent) await note.records.revert(note.sessionId)
    await note.records.delete(note.sessionId)
    forget(note)
    if (links.get(note.nativeId)) await links.set(note.nativeId, null)
    changed()
  }

  async function moveOne (id) {
    const records = session.current
    const original = await notes.get(id, false)
    if (!original) return
    if (!records) throw new Error('Not connected')
    arriving++
    try {
      const sessionId = await records.adopt(_.omit(original, 'id', '@context'), { except: ['public', 'cursorPos'] })
      const entry = (await records.list()).find(entry => entry.id === sessionId)
      if (original.public) await links.set(entry.nativeId, original.public)
      // Another tab may have changed it in the meantime.
      const latest = await notes.get(id, false)
      if (latest && latest.content !== original.content) {
        await records.update(sessionId, _.pick(latest, 'content', 'lastEdited'))
        entry.record.content = latest.content
      }
      const double = bySession(sessionId)
      if (double) removeDoc(id, double.id)
      else keepDetails(remember(id, entry, records), _.pick(original, 'lastEdited', 'cursorPos'))
      removing.add(id)
      await notes.remove(id)
    } finally {
      arriving--
    }
    changed()
  }

  /** A JSON note was deleted in another app, or moved on another device. */
  async function gone ({ id, origin, oldValue, lastCommonValue }) {
    const edited = origin === 'conflict' && oldValue.content !== (lastCommonValue && lastCommonValue.content)
    if (edited && !isBlank(oldValue.content)) return api.set(id, oldValue)
    await session.sync()
    await refresh()
    // Typed in the meantime, so it is a new note now.
    if (known.has(id) || tails.has(id) || !litewrite.docs.get(id)) return
    const moved = [...known.values()].find(note => note.stored === oldValue.content)
    removeDoc(id, moved && moved.id)
  }

  const api = {
    get: async id => {
      const note = known.get(id)
      const record = note && await note.records.get(note.sessionId)
      return record ? asDoc(note, { record }) : json.get(id)
    },

    async getAll () {
      const all = await json.getAll()
      const records = session.current
      if (!records) return all
      await links.load()
      shown = records
      for (const entry of await records.list()) {
        const saved = details(entry.id)
        if (isBlank(entry.record.content) && !saved) continue
        const id = saved && !all[saved.id] ? saved.id : encode(entry.id)
        all[id] = asDoc(remember(id, entry, records), entry)
      }
      return all
    },

    // The editor saves at every keystroke. While a note waits for its turn, a
    // newer version replaces it.
    set (id, doc) {
      if (!session.current && !known.has(id) && !tails.has(id)) return json.set(id, doc)
      const note = known.get(id)
      if (note && note.stored !== doc.content) note.typed = Date.now()
      const queued = waiting.get(id)
      if (queued) {
        queued.doc = doc
        return queued.saved
      }
      const entry = { doc }
      waiting.set(id, entry)
      entry.saved = inOrder(id, () => {
        if (waiting.get(id) === entry) waiting.delete(id)
        return write(id, entry.doc)
      }).then(() => { if (failed.delete(id)) reportSoon() }, error => {
        failed.add(id)
        reportSoon()
        throw error
      })
      return entry.saved
    },

    remove (id) {
      waiting.delete(id)
      failed.delete(id)
      return inOrder(id, () => erase(id))
    },

    on (type, callback) {
      notes.on(type, event => {
        reportSoon()
        if (session.current && !event.newValue) {
          if (!removing.delete(event.id)) gone(event).catch(console.error)
        } else if (!known.has(event.id)) callback(event)
      })
    },

    /** Call this once the collection has the notes of getAll. */
    start () {
      started = true
      links.on((nativeId, url) => {
        const note = [...known.values()].find(note => note.nativeId === nativeId)
        const doc = note && litewrite.docs.get(note.id)
        if (!doc || (doc.get('public') || null) === url) return
        doc.set({ public: url })
        litewrite.docs.trigger('remoteUpdate', note.id)
      })
      return refresh()
    },

    refresh,

    /** Moves the JSON notes to the storage's own format. Resolves with the number that stayed. */
    async move (onProgress = () => {}) {
      const all = await movable()
      let stayed = 0
      for (const [index, { id }] of all.entries()) {
        onProgress(index + 1, all.length)
        try {
          await inOrder(id, () => moveOne(id))
        } catch (error) {
          console.warn('A note stays where it is: ' + error.message)
          // Trying again would not help.
          if (error.lost) refused.add(id)
          stayed++
        }
      }
      await refresh()
      return stayed
    }
  }
  return api
}
