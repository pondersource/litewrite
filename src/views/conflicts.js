const lang = require('../translations/conflicts')

// While two devices type in the same note, almost every letter is a conflict.
const SAME_EVENT = 60 * 1000

/**
 * At the bottom of the window: which edits were replaced. Edits that a note
 * loses shortly after each other share one line, with the first lost version.
 */
module.exports = function conflictsView () {
  const latest = new Map()
  const list = document.createElement('div')
  list.className = 'conflicts'
  // Exists before the first message, so that screen readers announce it.
  list.setAttribute('role', 'status')
  document.body.append(list)

  function button (label, onClick) {
    const element = document.createElement('button')
    element.type = 'button'
    element.textContent = label
    element.addEventListener('click', onClick)
    return element
  }

  return {
    add ({ id, title, deleted, back, restore }) {
      const message = (deleted ? lang.deleted : back ? lang.back : lang.changed)(title)
      const last = latest.get(id)
      if (restore && last && last.row.isConnected && Date.now() - last.time < SAME_EVENT) {
        last.time = Date.now()
        last.text.textContent = message
        return
      }
      const row = document.createElement('div')
      const text = document.createElement('p')
      text.textContent = message
      if (restore) latest.set(id, { row, text, time: Date.now() })
      const close = button('×', () => row.remove())
      close.className = 'close'
      close.setAttribute('aria-label', lang.close)
      row.append(text)
      if (restore) {
        row.append(button(lang.useMine, async event => {
          event.target.disabled = true
          try {
            await restore()
            row.remove()
          } catch (error) {
            console.error(error)
            event.target.disabled = false
          }
        }))
      }
      row.append(close)
      list.append(row)
    },
    clear: () => list.replaceChildren()
  }
}
