const lang = require('../translations/conflicts')

/** At the bottom of the window: which edits were replaced, one line for each. */
module.exports = function conflictsView () {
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
    add ({ title, deleted, back, restore }) {
      const row = document.createElement('div')
      const text = document.createElement('p')
      text.textContent = (deleted ? lang.deleted : back ? lang.back : lang.changed)(title)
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
