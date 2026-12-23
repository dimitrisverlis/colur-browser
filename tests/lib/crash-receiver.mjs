// Crash report receiver for tests on this PC. It listens on 127.0.0.1 only and keeps
// each report in memory, so a test can check exactly what the browser sent.
import { createServer } from 'node:http'

const MAX_BYTES = 40 * 1024 * 1024

async function readBody(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BYTES) throw new Error('Report too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

export async function startCrashReceiver(port = 0) {
  const reports = []
  const server = createServer(async (request, response) => {
    try {
      const body = await readBody(request)
      const form = await new Response(body, { headers: request.headers }).formData()
      const fields = {}
      for (const [name, value] of form) {
        fields[name] = typeof value === 'string' ? value : { file: value.name, type: value.type, bytes: value.size }
        // What is known about the crash, as the browser wrote it.
        if (value.type === 'application/json') Object.assign(fields, JSON.parse(await value.text()))
      }
      reports.push({ at: new Date().toISOString(), bytes: body.length, fields })
      response.end(`CrashID=bp-test-${reports.length}\n`)
    } catch (error) {
      response.statusCode = 400
      response.end(String(error.message))
    }
  })
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${server.address().port}/submit`,
    reports,
    close: () => new Promise(resolve => server.close(resolve)),
  }
}
