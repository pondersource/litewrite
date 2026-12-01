const { test, expect } = require('@playwright/test')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

function boot (source) {
  const rows = new Map()
  const preferences = {}
  const externalLinks = []
  const core = 'https://atomicdata.dev/properties/'
  const table = 'https://atomic.example/notes'
  const rowClass = table + '/note'
  let launchUrl
  let nextRow = 0

  function resource (subject) {
    const props = { ...rows.get(subject) }
    return {
      get: property => props[property],
      set: (property, value) => { props[property] = value },
      save: async () => { rows.set(subject, props) },
      destroy: async () => { rows.delete(subject) }
    }
  }

  const store = {
    getData: async () => ({ table, rowClass }),
    query: async ({ property, value }) =>
      [...rows].filter(([, props]) => props[property] === value).map(([subject]) => subject),
    getMany: async subjects => subjects.map(resource),
    newResource: async ({ parent, isA, propVals }) => {
      rows.set(table + '/' + ++nextRow, { ...propVals, [core + 'parent']: parent, [core + 'isA']: isA })
    }
  }

  async function render () {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
    const { view } = await import(url)
    URL.revokeObjectURL(url)
    const root = document.getElementById('root')
    root.replaceChildren()
    await view({ root, store })
  }

  // A new view instance is tested in a clean document with the same saved rows.
  window.addEventListener('message', ({ data }) => {
    if (data === 'saved-state') window.parent.postMessage({ rows: [...rows], preferences, externalLinks, url: launchUrl?.href }, '*')
  })
  window.addEventListener('message', ({ data }) => {
    if (!Array.isArray(data?.rows)) return
    for (const [subject, props] of data.rows) rows.set(subject, props)
    nextRow = rows.size
    if (data.hostUI) {
      Object.assign(preferences, data.preferences)
      launchUrl = new URL(data.url || 'https://atomic.example/app/show?subject=did%3Aad%3Alitewrite')
      store.ui = {
        getPreferences: async () => ({ ...preferences }),
        setPreference: async (key, value) => {
          if (value === null) delete preferences[key]
          else preferences[key] = value
        },
        getAppLaunchInfo: async () => ({ url: launchUrl.href, query: Object.fromEntries(launchUrl.searchParams) }),
        replaceAppRoute: async ({ note }) => {
          if (note === null) launchUrl.searchParams.delete('note')
          else launchUrl.searchParams.set('note', note)
        },
        openExternal: async url => { externalLinks.push(url); return true },
        confirm: async () => true
      }
    }
    render().catch(error => { document.getElementById('root').textContent = error.message })
  })
}

async function openHarness (page) {
  const source = readFileSync(join(__dirname, '../../atomic/litewrite-0.1.2.js'), 'utf8')
  const payload = JSON.stringify(source).replace(/</g, '\\u003c')
  const frameDocument = `<!doctype html>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-demo' blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'">
    <div id="root"></div>
    <script type="module" nonce="demo">(${boot})(${payload})</script>`

  await page.setContent('<iframe id="atomic" width="1200" height="680" sandbox="allow-scripts allow-modals"></iframe>')
  const frame = page.frameLocator('#atomic')
  const editor = frame.locator('#editor')
  const diagnostics = []
  page.on('pageerror', error => diagnostics.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') diagnostics.push(message.text())
  })

  async function open (state = { rows: [] }) {
    await page.locator('#atomic').evaluate((element, { frameDocument, state }) => new Promise(resolve => {
      element.addEventListener('load', () => {
        element.contentWindow.postMessage(state, '*')
        resolve()
      }, { once: true })
      element.srcdoc = frameDocument
    }), { frameDocument, state })
    await expect(editor).toBeEnabled()
  }

  async function savedState () {
    return page.locator('#atomic').evaluate(element => new Promise(resolve => {
      window.addEventListener('message', event => resolve(event.data), { once: true })
      element.contentWindow.postMessage('saved-state', '*')
    }))
  }
  return { frame, editor, diagnostics, open, savedState }
}

function existingNotes () {
  const core = 'https://atomicdata.dev/properties/'
  const table = 'https://atomic.example/notes'
  return Array.from({ length: 10 }, (_, index) => {
    const id = 'note-' + index
    const content = index === 0 ? 'Older note' : 'Note ' + index
    const note = { id, title: content, content, lastEdited: index + 1 }
    return [table + '/' + index, {
      [core + 'parent']: table,
      [core + 'isA']: [table + '/note'],
      [core + 'shortname']: id,
      [core + 'description']: 'litewrite-note/v1\n' + JSON.stringify(note)
    }]
  })
}

test('the verified bundle opens and saves Litewrite notes in Atomic’s opaque sandbox', async ({ page }) => {
  const { frame, editor, diagnostics, open, savedState } = await openHarness(page)
  await open()
  await expect(frame.locator('#sharing')).toBeHidden()
  await editor.fill('Atomic note <b>with literal HTML</b>')
  await expect(frame.getByRole('status')).toHaveText('Saved to Atomic')
  await expect(frame.locator('.highlights b')).toHaveCount(0)

  expect((await savedState()).rows).toHaveLength(1)
  await frame.locator('#add').click()
  await expect(editor).toHaveValue('')
  await editor.fill('A distinct second note')
  await expect(frame.getByRole('status')).toHaveText('Saved to Atomic')

  const saved = await savedState()
  expect(saved.rows).toHaveLength(2)
  await open(saved)
  await expect(editor).toHaveValue('A distinct second note')
  await frame.locator('#entries .item').filter({ hasText: 'Atomic note' }).click()
  await expect(editor).toHaveValue('Atomic note <b>with literal HTML</b>')

  await frame.getByRole('link', { name: 'open source' }).click()
  await expect(frame.getByRole('dialog')).toBeVisible()
  await expect(frame.getByRole('textbox', { name: 'Link' })).toHaveValue('https://github.com/litewrite/litewrite')
  await frame.getByRole('button', { name: 'Close' }).click()

  await frame.locator('#delete').click()
  await frame.getByRole('button', { name: 'Cancel' }).click()
  await expect(editor).toHaveValue('Atomic note <b>with literal HTML</b>')
  await frame.locator('#delete').click()
  await frame.getByRole('button', { name: 'Delete' }).click()
  await expect(editor).toHaveValue('')
  await frame.locator('#entries .item').filter({ hasText: 'A distinct second note' }).click()
  await expect(frame.getByRole('status')).toHaveText('Saved to Atomic')
  expect((await savedState()).rows).toHaveLength(1)
  expect(diagnostics).toEqual([])
})

test('the embedded UI delegates external links, deletion and private preferences to the host', async ({ page }) => {
  const { frame, editor, open, savedState } = await openHarness(page)
  await open({ rows: existingNotes(), hostUI: true })
  await expect(editor).toHaveValue('Note 9')

  const search = frame.getByRole('searchbox')
  await search.click()
  await search.pressSequentially('older')
  await expect(editor).toHaveValue('Older note')
  const saved = await savedState()
  expect(saved.preferences.searchQuery).toBe('older')
  expect(saved.preferences.activeNote).toBe('note-0')

  await open({ rows: [saved.rows[0], saved.rows[9]], preferences: saved.preferences, hostUI: true })
  await expect(editor).toHaveValue('Older note')
  await expect(search).toBeVisible()
  await expect(search).toHaveValue('older')
  await expect(frame.locator('#entries .item')).toHaveCount(1)

  await frame.getByRole('link', { name: 'open source' }).click()
  expect((await savedState()).externalLinks).toEqual(['https://github.com/litewrite/litewrite'])
  await frame.locator('#delete').click()
  await expect(editor).toHaveValue('')
})

test('links open the matching note and follow the selection in the host URL', async ({ page }) => {
  const { frame, editor, open, savedState } = await openHarness(page)
  const appUrl = 'https://atomic.example/app/show?subject=did%3Aad%3Alitewrite&view=notes'
  await open({
    rows: existingNotes(),
    hostUI: true,
    preferences: { activeNote: 'note-9' },
    url: appUrl + '&note=' + encodeURIComponent('#!(note-0)-older-note')
  })
  await expect(editor).toHaveValue('Older note')
  expect((await savedState()).url).toBe(appUrl + '&note=note-0')

  const link = frame.getByRole('link', { name: 'Note 3', exact: true })
  await expect(link).toHaveAttribute('href', appUrl + '&note=note-3')
  await link.click()
  await expect(editor).toHaveValue('Note 3')
  const saved = await savedState()
  expect(saved.url).toBe(appUrl + '&note=note-3')

  await open({ ...saved, hostUI: true, preferences: { activeNote: 'note-9' } })
  await expect(editor).toHaveValue('Note 3')
  await frame.locator('#delete').click()
  await expect(editor).toHaveValue('')
  expect((await savedState()).url).toBe(appUrl)
})
