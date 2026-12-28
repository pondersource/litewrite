const _ = require('underscore')
const Backbone = require('backbone')
const Litewrite = require('./litewrite')
const Router = require('./router')
const utils = require('./utils')
const connectStandalone = require('./standalone-storage')

// Keep the hash across standalone storage initialization.
const originalHash = window.location.hash

if (window.PRODUCTION && 'serviceWorker' in navigator) utils.registerServiceWorker()

// Show what another app or device wrote in the open note. Otherwise the next
// keystroke here would save the old text over it.
function showRemoteUpdate (id) {
  const { doc, docs } = litewrite
  if (doc.id !== id) return

  // This is not an edit, so lastEdited stays the one of the other side.
  doc.off(null, doc.updateLastEdited)
  doc.set(_.omit(docs.get(id).toJSON(), 'cursorPos'))
  doc
    .on('change:content', doc.updateLastEdited)
    .on('change:public', doc.updateLastEdited)
    .trigger('update')
}

const litewrite = new Litewrite(connectStandalone).on('ready', () => {
  window.location.hash = originalHash
  Backbone.history.start()
  litewrite.docs.on('remoteUpdate', showRemoteUpdate)
})
litewrite.router = new Router({ litewrite })
