const lang = require('../translations/native-notes')

/**
 * Below the note: what is not saved in the storage yet, and an offer to convert
 * the older notes. Empty as long as there is nothing to say.
 */
module.exports = function nativeNotesView (move) {
  const element = document.createElement('div')
  element.id = 'native-notes'
  element.className = 'native-notes'
  const problem = document.createElement('p')
  problem.setAttribute('role', 'status')
  const offer = document.createElement('p')
  const text = document.createElement('span')
  text.setAttribute('role', 'status')
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = lang.convert
  offer.append(text, ' ', button)
  element.append(problem, offer)
  document.getElementById('snap-content').append(element)

  let last
  let moving = false
  let stayed = 0

  function render () {
    const { connected, error, unsent, refused, undeleted, failed, movable } = last
    const lines = []
    if (failed) lines.push(lang.failed)
    if (refused.length) lines.push(lang.refused(refused.length) + ' (' + refused[0] + ')')
    if (undeleted.length) lines.push(lang.undeleted(undeleted.length) + ' (' + undeleted[0] + ')')
    // While online a change is sent within seconds.
    if (unsent > refused.length && (!connected || error || !navigator.onLine)) lines.push(lang.unsent(unsent - refused.length))
    // The error of being offline is no news.
    if (error && navigator.onLine) lines.push(error)
    problem.textContent = lines.join(' ')
    problem.hidden = !lines.length

    if (moving) return
    const canMove = connected && navigator.onLine && movable > 0
    text.textContent = [stayed && lang.stayed(stayed), canMove && !stayed && lang.old(movable)].filter(Boolean).join(' ')
    button.hidden = !canMove
    offer.hidden = !canMove && !stayed
  }

  button.addEventListener('click', async () => {
    moving = true
    button.hidden = true
    try {
      stayed = await move((i, n) => { text.textContent = lang.converting(i, n) })
    } finally {
      moving = false
      render()
    }
  })
  window.addEventListener('online', () => last && render())
  window.addEventListener('offline', () => last && render())

  element.hidden = true
  return function show (status) {
    last = status
    element.hidden = false
    render()
  }
}
