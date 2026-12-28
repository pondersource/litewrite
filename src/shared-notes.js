const _ = require('underscore')

const FIELDS = ['title', 'content', 'lastEdited', 'public', 'cursorPos']

// Other apps keep their notes in the same folder. Write only the fields that
// belong to Litewrite, so that theirs stay as they are.
module.exports = function sharedNotes (notes) {
  return {
    get: id => notes.get(id),
    getAll: () => notes.getAll(),
    remove: id => notes.remove(id),
    on: (type, callback) => notes.on(type, callback),
    async set (id, doc) {
      const fields = _.pick(doc, FIELDS)
      if (await notes.get(id, false)) return notes.update(id, fields)
      return notes.set(id, fields)
    }
  }
}
