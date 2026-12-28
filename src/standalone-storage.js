module.exports = function connectStandalone (litewrite) {
  const RemoteStorage = require('remotestoragejs')
  const { Notes } = require('@pondersource/notes-module')
  const Widget = require('remotestorage-widget')
  const State = require('./models/state')
  const sharedNotes = require('./shared-notes')
  const withConflicts = require('./conflicts')
  const storageApiKeys = require('./storage-providers.json')

  RemoteStorage.Atomic.loadSDK = () => {
    const sdk = new URL('atomic-sdk/index.mjs', document.baseURI)
    return import(/* webpackIgnore: true */ sdk.href)
  }
  const rs = new RemoteStorage({ modules: [Notes] })
  rs.setApiKeys(storageApiKeys)
  rs.access.claim('documents', 'rw')
  rs.caching.enable('/documents/notes/')
  new Widget(rs, { solidProviders: { allowAnyProvider: true } }).attach('remotestorage-connect')
  rs.on('connected', () => litewrite.triggerConnected(rs.backend))
  rs.on('disconnected', litewrite.triggerDisconnected)

  return {
    documents: withConflicts({ litewrite, notes: rs.documents.notes, documents: sharedNotes(rs.documents.notes) }),
    publicDocuments: rs.documents.publicPages,
    state: new State()
  }
}
