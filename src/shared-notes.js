const _ = require('underscore')

const FIELDS = ['title', 'content', 'lastEdited', 'public', 'cursorPos']

// Other apps keep their notes in the same folder. Write only the fields that
// belong to Litewrite, so that theirs stay as they are.
module.exports = function sharedNotes (notes) {
  // The collection also saves what it got from elsewhere. That is no edit, and
  // writing it again could replace what was typed there in the meantime.
  const received = new Set()
  const key = (id, note) => id + ' ' + note.lastEdited
  notes.on('change', ({ id, origin, newValue }) => {
    if (newValue && origin !== 'window') received.add(key(id, newValue))
  })

  return {
    get: id => notes.get(id),
    getAll: () => notes.getAll(),
    remove: id => notes.remove(id),
    on: (type, callback) => notes.on(type, callback),
    async set (id, doc) {
      if (received.has(key(id, doc))) return
      const fields = _.pick(doc, FIELDS)
      if (await notes.get(id, false)) return notes.update(id, fields)
      return notes.set(id, fields)
    }
  }
}
