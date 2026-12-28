const { test, expect } = require('@playwright/test')
const { REMOTESTORAGE_URL, TEST_USERNAME } = require('./support/env')
const { connectWidget, readStorageItem } = require('./support/remote-storage')

test('edits a note from another app and keeps what that app stored with it', async ({ page, request }) => {
  await page.goto('/')
  const accessToken = await connectWidget(page)

  const id = '6a1f0c0e-5f0b-4d0e-9d0a-0f6f5d7c1b11'
  const path = `documents/notes/${id}`
  const marker = `other-app-${Date.now().toString(36)}`
  // The document as Notes Together writes it.
  const response = await request.put(`${REMOTESTORAGE_URL}/storage/${TEST_USERNAME}/${path}`, {
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json; charset=UTF-8' },
    data: JSON.stringify({
      '@context': 'http://remotestorage.io/spec/modules/documents/note',
      id,
      mimeType: 'text/markdown;hint=COMMONMARK',
      title: marker,
      content: marker,
      date: '2026-01-02T03:04:05.000Z',
      isLocked: false,
      lastEdited: Date.now()
    })
  })
  expect(response.ok()).toBe(true)

  await page.locator('#entries .item').filter({ hasText: marker }).click({ timeout: 20 * 1000 })
  await expect(page.locator('#editor')).toHaveValue(marker)
  await page.locator('#editor').fill(`${marker} edited`)

  await expect(async () => {
    const stored = await (await readStorageItem(request, { path, accessToken })).json()
    expect(stored).toMatchObject({
      content: `${marker} edited`,
      mimeType: 'text/markdown;hint=COMMONMARK',
      date: '2026-01-02T03:04:05.000Z',
      isLocked: false
    })
  }).toPass({ timeout: 20 * 1000 })
})

test('shows an edit from elsewhere in the note that is open', async ({ page, request }) => {
  await page.goto('/')
  const accessToken = await connectWidget(page)
  const marker = `open-note-${Date.now().toString(36)}`
  const options = { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json; charset=UTF-8' } }

  await page.locator('#add').click()
  await page.locator('#editor').fill(marker)
  let path, stored
  await expect(async () => {
    const { items } = await (await readStorageItem(request, { path: 'documents/notes/', accessToken })).json()
    for (const id of Object.keys(items)) {
      const doc = await (await readStorageItem(request, { path: `documents/notes/${id}`, accessToken })).json()
      if (doc.content === marker) {
        path = `documents/notes/${id}`
        stored = doc
      }
    }
    expect(path).toBeTruthy()
  }).toPass({ timeout: 15 * 1000 })

  const edit = { ...stored, content: `${marker} elsewhere`, lastEdited: Date.now() }
  await request.put(`${REMOTESTORAGE_URL}/storage/${TEST_USERNAME}/${path}`, { ...options, data: JSON.stringify(edit) })
  await expect(page.locator('#editor')).toHaveValue(edit.content, { timeout: 20 * 1000 })

  await page.locator('#editor').press('End')
  await page.locator('#editor').press('!')
  await expect(async () => {
    const doc = await (await readStorageItem(request, { path, accessToken })).json()
    expect(doc.content).toContain(' elsewhere')
    expect(doc.content).toContain('!')
  }).toPass({ timeout: 20 * 1000 })
})
