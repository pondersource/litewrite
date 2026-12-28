const _ = require('underscore')
const conflictsView = require('./views/conflicts')

const isBlank = note => !note || !note.content.trim()
const isSame = (a, b) => Boolean(a) === Boolean(b) &&
  (!a || (a.content === b.content && (a.public || null) === (b.public || null)))

/**
 * When a note was changed here and elsewhere at the same time, rs.js keeps the
 * version on the storage. This shows that version, and tells the person whose
 * edit it replaced. `notes` are the JSON notes, and `documents` is what the
 * collection saves them with.
 */
module.exports = function withConflicts ({ litewrite, notes, documents }) {
  const saving = new Map()
  const ready = new Promise(resolve => litewrite.once('ready', resolve))
  const view = conflictsView()
  litewrite.on('disconnected', view.clear)

  function show (note) {
    const { docs } = litewrite
    // A field that this version does not have must not stay from the other one.
    docs.set([{ ...docs.model.prototype.defaults, ...note }], { remove: false })
    docs.trigger('remoteUpdate', note.id)
    litewrite.app.entries.render()
  }

  function hide (id) {
    const isOpen = litewrite.doc.id === id
    // With these options Litewrite does not open another note.
    litewrite.docs.remove(id, isOpen ? {} : { success: true, error: true })
  }

  /** Saves the replaced version as a new edit, so that other devices show it too. */
  async function restore (id, note) {
    const mine = { ...note, lastEdited: Date.now() }
    // A note that is on the page is saved when it changes.
    if (!litewrite.docs.get(id)) await notes.set(id, mine)
    show(mine)
    if (litewrite.doc.id !== id) litewrite.open(id)
  }

  async function onConflict ({ id, oldValue, newValue, lastCommonValue }) {
    const pending = saving.get(id)
    await ready
    const { docs } = litewrite
    // Changes from before this one, that the collection did not show yet.
    docs.events = docs.events.filter(event => event.id !== id)
    if (newValue) show(newValue)
    else hide(id)

    if (!isSame(oldValue, newValue) && !isSame(oldValue, lastCommonValue)) {
      // Litewrite empties a note before it deletes it.
      const deleted = isBlank(newValue)
      if (!isBlank(oldValue)) view.add({ id, title: (deleted ? oldValue : newValue).title, deleted, restore: () => restore(id, oldValue) })
      else if (!deleted) view.add({ id, title: newValue.title, back: true })
    }

    // An edit from before the conflict that was still being saved may have
    // ended up on top of the version that is shown now.
    if (!pending) return
    await pending
    const doc = docs.get(id)
    const stored = await notes.get(id, false)
    if ((doc && doc.get('content')) !== (newValue && newValue.content) || isSame(stored, newValue)) return
    await (newValue ? notes.set(id, newValue) : notes.remove(id))
  }

  return {
    ...documents,

    set (id, doc) {
      const saved = documents.set(id, doc)
      const settled = saved.then(_.noop, _.noop).then(() => {
        if (saving.get(id) === settled) saving.delete(id)
      })
      saving.set(id, settled)
      return saved
    },

    on (type, callback) {
      documents.on(type, event => {
        if (event.origin === 'conflict') onConflict(event).catch(console.error)
        // Some storages report the own save of this page. By the time the
        // collection handles that, the note can be deleted here.
        else if (!_.isEqual(event.oldValue, event.newValue)) callback(event)
      })
    }
  }
}
