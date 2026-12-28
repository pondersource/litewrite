module.exports = function connectStandalone (litewrite) {
  const RemoteStorage = require('remotestoragejs')
  const { Notes } = require('@pondersource/notes-module')
  const { notesSession } = require('@pondersource/notes-module/session')
  const Widget = require('remotestorage-widget')
  const State = require('./models/state')
  const withConflicts = require('./conflicts')
  const nativeNotes = require('./native-notes')
  const nativeNotesView = require('./views/native-notes')
  const shareLinks = require('./share-links')
  const storageApiKeys = require('./storage-providers.json')

  RemoteStorage.Atomic.loadSDK = () => {
    const sdk = new URL('atomic-sdk/index.mjs', document.baseURI)
    return import(/* webpackIgnore: true */ sdk.href)
  }
  const rs = new RemoteStorage({ modules: [Notes] })
  rs.setApiKeys(storageApiKeys)
  rs.access.claim('documents', 'rw')
  rs.caching.enable('/documents/notes/')

  // This listens for a disconnect before Litewrite does, so that a note that is
  // written after it is not saved in the old account.
  const documents = nativeNotes({
    litewrite,
    notes: rs.documents.notes,
    links: shareLinks(rs.scope('/documents/litewrite/'), () => rs.caching.enable('/documents/litewrite/')),
    openSession: options => notesSession(rs, options),
    device: window.localStorage,
    onStatus: status => show(status)
  })
  const show = nativeNotesView(documents.move)
  litewrite.on('ready', documents.start)

  new Widget(rs, { solidProviders: { allowAnyProvider: true } }).attach('remotestorage-connect')
  rs.on('connected', () => litewrite.triggerConnected(rs.backend))
  rs.on('disconnected', litewrite.triggerDisconnected)

  return {
    documents: withConflicts({ litewrite, notes: rs.documents.notes, documents }),
    publicDocuments: rs.documents.publicPages,
    state: new State()
  }
}
