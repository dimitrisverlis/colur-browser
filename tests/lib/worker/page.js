// The page from which the test speaks with all the other places. A place in a web page is [the page, the place].
globalThis.ask = async (where, what, ...how) => {
  const { value, error } = await (Array.isArray(where) ? chrome.tabs.sendMessage(where[0], { where: where[1], what, how }) : chrome.runtime.sendMessage({ where, what, how }))
  if (error) throw new Error(error)
  return value
}

// A press on the button asks for one more permission. As in many extensions there is something to look up first.
document.querySelector('button').addEventListener('click', async () => {
  const history = { permissions: ['history'] }
  window.answers = [await chrome.permissions.contains(history)]
  await new Promise(resolve => setTimeout(resolve, 300))
  window.answers.push(await chrome.permissions.request(history))
  window.answers.push(await ask('worker', 'want', 'bookmarks'))
})
