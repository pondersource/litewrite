const { test: base, expect } = require('@playwright/test')
const { fixtures } = require('../rs-stub/playwright.cjs')

const folder = '/documents/notes/'

// The app is on localhost and the storage is in the test. Nothing else may be reached.
const blockOthers = context => context.route(url => !['localhost', 'storage.test'].includes(url.hostname), route => route.abort())

const test = base.extend(fixtures).extend({
  context: async ({ context }, use) => {
    await blockOthers(context)
    await use(context)
  },
  newDevice: async ({ newDevice }, use) => {
    await use(async options => {
      const page = await newDevice(options)
      await blockOthers(page.context())
      return page
    })
  }
})

const editor = page => page.getByPlaceholder('Write …')
const entry = (page, title) => page.locator('#entries .item').filter({ hasText: title })
const contents = storage => storage.paths(folder).map(path => storage.json(path).content)
const pathOf = (storage, content) => storage.paths(folder).find(path => storage.json(path).content === content)

// Opens the app and waits until the note that it opens first is shown.
async function open (page) {
  await page.goto('/')
  await expect(editor(page)).not.toHaveValue('')
}

// Starts a new note next to the ones that are there.
async function write (page, text) {
  await page.locator('#add').click()
  await expect(editor(page)).toHaveValue('')
  await editor(page).fill(text)
}

// A note as another app or device saves it.
const note = (id, content, fields) => ({
  '@context': 'http://remotestorage.io/spec/modules/documents/note',
  id,
  title: content.split('\n')[0],
  content,
  lastEdited: Date.now(),
  ...fields
})

test('a note is saved, edited and removed', async ({ page, storage }) => {
  await open(page)
  await write(page, 'Groceries\nMilk')
  await expect.poll(() => contents(storage)).toContain('Groceries\nMilk')
  const path = pathOf(storage, 'Groceries\nMilk')
  expect(storage.json(path)).toMatchObject({ id: path.slice(folder.length), title: 'Groceries' })
  expect(storage.contentType(path)).toMatch(/^application\/json/)

  await editor(page).fill('Shopping\nMilk and bread')
  await expect(entry(page, 'Shopping')).toBeVisible()
  await expect.poll(() => storage.json(path)).toMatchObject({ title: 'Shopping', content: 'Shopping\nMilk and bread' })

  // Deleting empties the note. It goes away when another note is opened.
  page.once('dialog', dialog => dialog.accept())
  await page.getByText('delete', { exact: true }).click()
  await expect(editor(page)).toHaveValue('')
  await entry(page, 'Litewrite').click()
  await expect.poll(() => storage.paths(folder)).not.toContain(path)
  await expect(page.locator('#entries .item')).toHaveCount(1)
})

test('notes are the same on a second device, in both directions', async ({ page, storage, newDevice }) => {
  await open(page)
  await write(page, 'Written on the first')
  await expect.poll(() => contents(storage)).toContain('Written on the first')

  const other = await newDevice()
  await other.goto('/')
  await expect(page.locator('#entries .item')).toHaveCount(2)
  // The welcome note is not saved, and only shows where there are no notes yet.
  await expect(other.locator('#entries .item')).toHaveCount(1)
  await expect(editor(other)).toHaveValue('Written on the first')
  await editor(other).fill('Changed on the second')

  // The first device has this note open.
  await expect(editor(page)).toHaveValue('Changed on the second')
  await expect(entry(page, 'Changed on the second')).toBeVisible()
})

test('a note from another app appears, keeps the fields of that app and goes away again', async ({ page, storage }) => {
  await storage.write(folder + 'mine', note('mine', 'My own note'))
  await open(page)
  await expect(editor(page)).toHaveValue('My own note')
  const path = folder + 'theirs'
  await storage.write(path, note('theirs', 'From elsewhere', { mimeType: 'text/markdown', isLocked: false }))

  await entry(page, 'From elsewhere').click()
  await editor(page).fill('From elsewhere, edited here')
  await expect.poll(() => storage.json(path)).toMatchObject({
    content: 'From elsewhere, edited here', mimeType: 'text/markdown', isLocked: false
  })

  await storage.remove(path)
  await expect(entry(page, 'From elsewhere')).toHaveCount(0)
  await expect(editor(page)).toHaveValue('My own note')
})

test('a note written offline survives a reload and is synced later', async ({ page, storage }) => {
  await storage.write(folder + 'old', note('old', 'Older note'))
  await open(page)
  storage.offline = true
  await write(page, 'Written on a train')
  await expect(page.locator('.rs-widget')).toHaveClass(/rs-offline/)
  await page.reload()
  await expect(entry(page, 'Written on a train')).toBeVisible()
  expect(contents(storage)).toEqual(['Older note'])

  storage.offline = false
  await storage.notify()
  await expect.poll(() => contents(storage).sort()).toEqual(['Older note', 'Written on a train'])
})

test('searching shows the notes that contain the words', async ({ page, storage }) => {
  // The search field only shows from ten notes on.
  for (let i = 1; i <= 10; i++) await storage.write(`${folder}n${i}`, note(`n${i}`, `Note ${i}\n${i === 7 ? 'zebra' : 'horse'}`))
  await open(page)
  await expect(page.locator('#entries .item')).toHaveCount(10)
  await page.getByPlaceholder('Search').pressSequentially('zebra')
  await expect(page.locator('#entries .item')).toHaveText(['Note 7'])
  await expect(editor(page)).toHaveValue('Note 7\nzebra')
  await expect(page.locator('.highlights mark')).toHaveText('zebra')
})

test('a shared note is a public page, until it is unshared', async ({ page, storage, request }) => {
  await open(page)
  await write(page, 'Read this <b>everyone</b>')
  await page.getByText('share', { exact: true }).click()
  const link = page.getByRole('link', { name: 'open', exact: true })
  await expect(link).toBeVisible()
  const url = await link.getAttribute('href')
  expect(url).toContain(storage.href + '/public/documents/notes/')
  const path = url.slice(storage.href.length)
  await expect.poll(() => storage.read(path)).toContain('Read this &lt;b&gt;everyone&lt;/b&gt;')
  expect(storage.contentType(path)).toBe('text/html')

  await page.getByText('unshare', { exact: true }).click()
  await expect(link).toBeHidden()
  await expect.poll(() => storage.paths('/public/')).toEqual([])
})

// Changes a note in the storage. The page only finds out when it syncs again.
async function whileOffline (storage, edit, path, body) {
  storage.offline = true
  await edit()
  storage.set(path, body && { type: 'application/json; charset=UTF-8', text: JSON.stringify(body) })
  storage.offline = false
  await storage.notify()
}

const notice = page => page.locator('.conflicts')

test('an edit that lost to another device is replaced, and can be put back', async ({ page, storage, newDevice }) => {
  const path = folder + 'plan'
  await storage.write(path, note('plan', 'Plan'))
  await open(page)
  // Saved before the edit here, so its date is older.
  const theirs = note('plan', 'Plan of the other device', { public: 'https://storage.test/their-page', isLocked: false })
  await whileOffline(storage, async () => {
    await editor(page).fill('My plan')
    await expect(entry(page, 'My plan')).toBeVisible()
  }, path, theirs)

  await expect(editor(page)).toHaveValue('Plan of the other device')
  await expect(page.locator('#entries .item')).toHaveText(['Plan of the other device'])
  await expect(notice(page)).toContainText('“Plan of the other device” was also changed on another device. That version is shown now.')
  // Nothing is written back.
  await storage.notify()
  expect(storage.json(path)).toEqual(theirs)

  const other = await newDevice()
  await open(other)
  await page.getByRole('button', { name: 'Use my version' }).click()
  await expect(notice(page)).toBeEmpty()
  await expect(editor(page)).toHaveValue('My plan')
  await expect.poll(() => storage.json(path)).toMatchObject({ content: 'My plan', title: 'My plan', isLocked: false })
  await expect(editor(other)).toHaveValue('My plan')
  await expect(notice(other)).toBeEmpty()
})

test('an edit of a note that was deleted elsewhere can be put back', async ({ page, storage }) => {
  const path = folder + 'plan'
  await storage.write(folder + 'other', note('other', 'Other note', { lastEdited: 1 }))
  await storage.write(path, note('plan', 'Plan', { mimeType: 'text/markdown' }))
  await open(page)
  // The stand-in would save the edit again, but rs.js has a conflict here too.
  const { sync } = storage
  storage.sync = args => {
    if (storage.offline || !args.changes.length || storage.read(path)) return sync.call(storage, args)
    storage.sync = sync
    const { answer } = sync.call(storage, { ...args, changes: [] })
    return { answer: { ...answer, conflicts: [path] } }
  }
  await whileOffline(storage, async () => {
    await editor(page).fill('My plan')
    await expect(entry(page, 'My plan')).toBeVisible()
  }, path, null)

  await expect(editor(page)).toHaveValue('Other note')
  await expect(page.locator('#entries .item')).toHaveText(['Other note'])
  await expect(notice(page)).toContainText('“My plan” was deleted on another device.')
  expect(storage.paths(folder)).toEqual([folder + 'other'])

  await page.getByRole('button', { name: 'Use my version' }).click()
  await expect(editor(page)).toHaveValue('My plan')
  await expect.poll(() => storage.json(path)).toMatchObject({ content: 'My plan', mimeType: 'text/markdown' })
})

test('a note that was changed elsewhere while it was deleted here comes back', async ({ page, storage }) => {
  const path = folder + 'plan'
  await storage.write(folder + 'other', note('other', 'Other note', { lastEdited: 1 }))
  await storage.write(path, note('plan', 'Plan'))
  await open(page)
  await whileOffline(storage, async () => {
    page.once('dialog', dialog => dialog.accept())
    await page.getByText('delete', { exact: true }).click()
    await entry(page, 'Other note').click()
    await expect(page.locator('#entries .item')).toHaveText(['Other note'])
  }, path, note('plan', 'Plan of the other device'))

  await expect(entry(page, 'Plan of the other device')).toBeVisible()
  // The note that is open stays open.
  await expect(editor(page)).toHaveValue('Other note')
  await expect(notice(page)).toContainText('so it is back')
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(notice(page)).toBeEmpty()
})

test('edits that a note loses shortly after each other share one notice', async ({ page, storage }) => {
  const path = folder + 'plan'
  await storage.write(path, note('plan', 'Plan'))
  await open(page)
  for (const [mine, theirs] of [['My long plan', 'Their plan'], ['Their plan!', 'Their new plan']]) {
    await whileOffline(storage, async () => {
      await editor(page).fill(mine)
      await expect(entry(page, mine)).toBeVisible()
    }, path, note('plan', theirs))
    await expect(editor(page)).toHaveValue(theirs)
  }
  await expect(notice(page).locator('p')).toHaveText(['“Their new plan” was also changed on another device. That version is shown now.'])
  await page.getByRole('button', { name: 'Use my version' }).click()
  await expect(editor(page)).toHaveValue('My long plan')
  await expect.poll(() => storage.json(path).content).toBe('My long plan')
})

test('a note stays deleted when the storage reports the save from just before', async ({ page, storage }) => {
  const path = folder + 'plan'
  await storage.write(folder + 'other', note('other', 'Other note', { lastEdited: 1 }))
  await storage.write(path, note('plan', 'Plan'))
  await open(page)
  // The page handles events after 400 ms. Here those of loading.
  await page.waitForTimeout(600)
  await page.evaluate(path => {
    const stub = window.__rsStub
    const doc = stub._read(path)
    stub._change(path, 'remote', doc, doc)
    window.confirm = () => true
    document.querySelector('#delete').click()
    document.querySelector('.item[data-id=other]').click()
  }, path)
  await expect(page.locator('#entries .item')).toHaveText(['Other note'])
  await expect.poll(() => storage.paths(folder)).toEqual([folder + 'other'])
  await page.waitForTimeout(600)
  await expect(page.locator('#entries .item')).toHaveText(['Other note'])
})

test('a change from another device is not saved again', async ({ page, storage }) => {
  const path = folder + 'plan'
  await storage.write(path, note('plan', 'Plan'))
  await open(page)
  await storage.write(path, note('plan', 'Plan, changed', { lastEdited: Date.now() + 1 }))
  const { revision } = storage.documents.get(path)
  await expect(editor(page)).toHaveValue('Plan, changed')
  // Lets the page save what it has to save.
  await editor(page).fill('Plan, changed here too')
  await expect.poll(() => storage.json(path).content).toBe('Plan, changed here too')
  expect(Number(storage.documents.get(path).revision)).toBe(Number(revision) + 1)
})

test('text that is typed before the notes are loaded becomes a note', async ({ page, storage }) => {
  await storage.write(folder + 'old', note('old', 'Older note'))
  let release
  const released = new Promise(resolve => { release = resolve })
  const sync = storage.sync
  storage.sync = async args => {
    await released
    return sync.call(storage, args).answer
  }
  await page.goto('/')
  await editor(page).fill('Typed early')
  release()
  await expect(page.locator('#entries .item')).toHaveText(['Typed early', 'Older note'])
  await expect(editor(page)).toHaveValue('Typed early')
  await expect.poll(() => contents(storage).sort()).toEqual(['Older note', 'Typed early'])
})

test.describe('without a connection', () => {
  test.use({ connected: false })

  test('notes made before connecting reach the storage', async ({ page, storage }) => {
    await storage.write(folder + 'old', note('old', 'Already in the storage'))
    await open(page)
    await write(page, 'Written before connecting')
    await expect(page.getByText('share', { exact: true })).toBeHidden()

    await page.locator('.rs-box-initial').click()
    await page.locator('button.rs-choose-rs').click()
    await page.locator('input[name=rs-user-address]').fill(storage.userAddress)
    await page.locator('button.rs-connect').click()
    await expect(page.locator('.rs-widget')).toHaveClass(/rs-state-connected/)

    await expect(entry(page, 'Already in the storage')).toBeVisible()
    await expect.poll(() => contents(storage)).toContain('Written before connecting')
    await expect(page.getByText('share', { exact: true })).toBeVisible()
  })
})
