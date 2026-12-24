// In a box without rights, where a page may run texts as scripts.
addEventListener('message', async ({ data, source }) => source.postMessage([await eval(data), origin, typeof window.chrome?.runtime].join(), '*'))
