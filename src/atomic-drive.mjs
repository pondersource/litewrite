/* global LITEWRITE_CSS, LITEWRITE_MARKUP */
import Litewrite from './litewrite.js'
import driveDocuments from './atomic-drive-storage.js'

function parseUrl (value) {
  try {
    return new URL(value)
  } catch {
    return undefined
  }
}

function legacyNoteId (hash) {
  if (typeof hash !== 'string') return undefined
  const match = hash.match(/^#!\(([^)]+)\)/)
  if (!match) return undefined
  try {
    return decodeURIComponent(match[1])
  } catch {
    return undefined
  }
}

function showDialog (root, message, value) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog')
    dialog.setAttribute('aria-label', message)
    const heading = document.createElement('p')
    heading.textContent = message
    dialog.append(heading)

    if (value) {
      const field = document.createElement('input')
      field.type = 'url'
      field.setAttribute('aria-label', 'Link')
      field.value = value
      field.readOnly = true
      field.addEventListener('focus', () => field.select())
      dialog.append(field)
    }

    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.textContent = value ? 'Close' : 'Cancel'
    cancel.addEventListener('click', () => dialog.close())
    dialog.append(cancel)

    if (!value) {
      const confirm = document.createElement('button')
      confirm.type = 'button'
      confirm.textContent = 'Delete'
      confirm.addEventListener('click', () => dialog.close('delete'))
      dialog.append(confirm)
    }

    dialog.addEventListener('close', () => {
      dialog.remove()
      resolve(dialog.returnValue === 'delete')
    }, { once: true })
    root.append(dialog)
    dialog.showModal()
  })
}

export async function view ({ root, store }) {
  const style = document.createElement('style')
  style.textContent = LITEWRITE_CSS
  root.innerHTML = LITEWRITE_MARKUP
  root.prepend(style)

  const status = root.querySelector('#remotestorage-connect')
  const editor = root.querySelector('#editor')
  const sourceLink = root.querySelector('footer a')
  sourceLink.addEventListener('click', async event => {
    event.preventDefault()
    if (store.ui?.openExternal) {
      try {
        await store.ui.openExternal(sourceLink.href)
        return
      } catch {
        // An older host may expose the bridge without handling the operation.
      }
    }
    await showDialog(root, 'Open-source link', sourceLink.href)
  })

  const confirmDelete = async title => {
    if (store.ui?.confirm) {
      try {
        return await store.ui.confirm({ title, danger: true, confirmLabel: 'Delete' })
      } catch {
        // Keep deletion working if the host does not implement confirmation.
      }
    }
    return showDialog(root, title)
  }

  status.setAttribute('role', 'status')
  editor.disabled = true
  const showStatus = message => { status.textContent = message }

  showStatus('Loading Atomic notes…')
  const [documents, preferences, launchInfo] = await Promise.all([
    driveDocuments(store, showStatus),
    store.ui?.getPreferences?.().catch(() => undefined),
    store.ui?.getAppLaunchInfo?.().catch(() => undefined)
  ])
  const appUrl = parseUrl(launchInfo?.url)
  const launchNote = launchInfo?.query?.note
  const savePreference = (key, value) => store.ui?.setPreference?.(key, value || null).catch(() => {})
  const noteHref = appUrl && (doc => {
    const url = new URL(appUrl)
    if (doc.isEmpty()) url.searchParams.delete('note')
    else url.searchParams.set('note', doc.id)
    if (legacyNoteId(url.hash)) url.hash = ''
    return url.href
  })

  await new Promise((resolve, reject) => {
    const litewrite = new Litewrite({
      documents,
      confirmDelete,
      noteHref,
      searchQuery: preferences?.searchQuery,
      setSearchQuery: value => savePreference('searchQuery', value),
      onError: reject,
      useHistory: false
    })
    litewrite.once('ready', () => {
      const byId = id => id && litewrite.docs.find(doc => doc.id === id)
      const linkedNote = byId(launchNote) || byId(legacyNoteId(launchNote || appUrl?.hash))
      let routedNote = launchNote ?? null
      litewrite.doc.on('change:id', doc => savePreference('activeNote', doc.id))
      litewrite.doc.on('change', doc => {
        const note = doc.isEmpty() ? null : doc.id
        if (note === routedNote) return
        routedNote = note
        store.ui?.replaceAppRoute?.({ note }).catch(() => {})
      })
      const initialNote = linkedNote && !linkedNote.isEmpty() ? linkedNote : byId(preferences?.activeNote)
      litewrite.open(initialNote)
      editor.disabled = false
      if (status.textContent === 'Loading Atomic notes…') showStatus('Atomic storage connected')
      resolve()
    })
  })
}
