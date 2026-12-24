// A tiny program for tests. It says how it was started and gives every word back, until it hears "end".
let rest = Buffer.alloc(0)

function say(message) {
  const words = Buffer.from(JSON.stringify(message))
  const length = Buffer.alloc(4)
  length.writeUInt32LE(words.length)
  process.stdout.write(Buffer.concat([length, words]))
}

process.stdin.on('data', chunk => {
  rest = Buffer.concat([rest, chunk])
  while (rest.length >= 4 && rest.length >= 4 + rest.readUInt32LE()) {
    const end = 4 + rest.readUInt32LE()
    const word = JSON.parse(rest.subarray(4, end))
    rest = rest.subarray(end)
    if (word === 'end') process.exit()
    say({ started: process.argv.slice(2), word })
  }
})
