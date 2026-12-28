const { test, expect } = require('@playwright/test')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const driveDocuments = require('../../src/atomic-drive-storage')

function boot (source) {
  const rows = new Map()
  const core = 'https://atomicdata.dev/properties/'
  const table = 'https://atomic.example/notes'
  const rowClass = table + '/note'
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
    if (data === 'saved-rows') window.parent.postMessage([...rows], '*')
  })
  window.addEventListener('message', ({ data }) => {
    if (Array.isArray(data)) {
      for (const [subject, props] of data) rows.set(subject, props)
      nextRow = rows.size
      render().catch(error => { document.getElementById('root').textContent = error.message })
    }
  })
}

test('the verified bundle opens and saves Litewrite notes in Atomic’s opaque sandbox', async ({ page }) => {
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

  async function open (rows) {
    await page.locator('#atomic').evaluate((element, { frameDocument, rows }) => new Promise(resolve => {
      element.addEventListener('load', () => {
        element.contentWindow.postMessage(rows, '*')
        resolve()
      }, { once: true })
      element.srcdoc = frameDocument
    }), { frameDocument, rows })
    await expect(editor).toBeEnabled()
  }

  async function savedRows () {
    return page.locator('#atomic').evaluate(element => new Promise(resolve => {
      window.addEventListener('message', event => resolve(event.data), { once: true })
      element.contentWindow.postMessage('saved-rows', '*')
    }))
  }

  await open([])
  await expect(editor).toHaveValue(/Good to see you/)
  await expect(editor).not.toHaveValue(/remoteStorage|Sync/)
  await expect(frame.locator('#sharing')).toBeHidden()
  await editor.fill('Atomic note <b>with literal HTML</b>')
  await expect(frame.getByRole('status')).toHaveText('Saved to Atomic')
  await expect(frame.locator('.highlights b')).toHaveCount(0)

  expect(await savedRows()).toHaveLength(1)
  await frame.locator('#add').click()
  await expect(editor).toHaveValue('')
  await editor.fill('A distinct second note')
  await expect(frame.getByRole('status')).toHaveText('Saved to Atomic')

  const saved = await savedRows()
  expect(saved).toHaveLength(2)
  await open(saved)
  await expect(editor).toHaveValue('A distinct second note')
  await frame.locator('#entries .item').filter({ hasText: 'Atomic note' }).click()
  await expect(editor).toHaveValue('Atomic note <b>with literal HTML</b>')

  // One damaged row does not hide the other notes.
  const damaged = structuredClone(saved)
  const description = 'https://atomicdata.dev/properties/description'
  damaged.find(([, props]) => props[description].includes('second note'))[1][description] = 'litewrite-note/v1\n{oops'
  await open(damaged)
  await expect(editor).toHaveValue('Atomic note <b>with literal HTML</b>')
  await expect(frame.getByRole('status')).toHaveText('One note cannot be read and is not shown.')
  expect(diagnostics).toEqual([])
})

test('typing saves the first and the latest text, not every keystroke', async () => {
  const core = 'https://atomicdata.dev/properties/'
  const rows = new Map()
  const saves = []
  const statuses = []
  function resource (subject) {
    const props = { ...rows.get(subject) }
    return {
      get: property => props[property],
      set: (property, value) => { props[property] = value },
      save: async () => { saves.push(props[core + 'name']); rows.set(subject, props) },
      destroy: async () => { rows.delete(subject) }
    }
  }
  const documents = await driveDocuments({
    getData: async () => ({ table: 'notes', rowClass: 'note' }),
    query: async ({ property, value }) =>
      [...rows].filter(([, props]) => props[property] === value).map(([subject]) => subject),
    getMany: async subjects => subjects.map(resource),
    newResource: async ({ parent, isA, propVals }) => {
      saves.push(propVals[core + 'name'])
      rows.set('row' + rows.size, { ...propVals, [core + 'parent']: parent, [core + 'isA']: isA })
    }
  }, status => statuses.push(status))
  const type = title => documents.set('a', { id: 'a', title, content: title })

  const first = type('w')
  await Promise.resolve()
  await Promise.all([first, type('wo'), type('wor'), type('word')])
  expect(saves).toEqual(['w', 'word'])
  expect((await documents.get('a')).content).toBe('word')
  expect(statuses.at(-1)).toBe('Saved to Atomic')

  // Text typed after a removal is a new save, after it.
  type('gone')
  documents.remove('a')
  await type('back')
  expect((await documents.get('a')).content).toBe('back')
})
