// In the world of the page itself.
addEventListener('from-script', ({ detail }) => (document.documentElement.dataset.main = `${detail.word} ${typeof window.chrome?.runtime?.id}`))
