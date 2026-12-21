/**
 * Hand a file to the browser.
 *
 * The anchor is attached before the click because some browsers ignore a click
 * on a detached one, and the object URL is revoked so its blob does not stay in
 * memory for the life of the page.
 */
export function download(name: string, body: string | Blob, type = 'text/plain;charset=utf-8') {
  const blob = typeof body === 'string' ? new Blob([body], { type }) : body
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  // The download starts asynchronously, and a URL revoked before it begins
  // hands the browser nothing.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/**
 * A file the person picked. A text file comes as text; one holding a zero
 * byte, such as a zip or a database, comes as base64 in data, which the
 * text of a binary file could not carry.
 */
export type PickedFile = { name: string; text: string; data?: string }

export function pickedFile(name: string, bytes: Uint8Array): PickedFile {
  if (!bytes.includes(0)) return { name, text: new TextDecoder().decode(bytes) }
  let binary = ''
  // In slices, since spreading a whole database into one call overflows the stack.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return { name, text: '', data: btoa(binary) }
}

/** Read one file the person picked. Resolves with null when the picker is dismissed. */
export function pickFile(accept: string): Promise<PickedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.style.display = 'none'
    document.body.appendChild(input)

    // Removed on change and on cancel alike, so a dismissed picker does not
    // leave the input in the document.
    const done = (value: PickedFile | null) => {
      input.remove()
      resolve(value)
    }

    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) return done(null)
      file
        .arrayBuffer()
        .then((buffer) => done(pickedFile(file.name, new Uint8Array(buffer))))
        .catch(() => done(null))
    })
    input.addEventListener('cancel', () => done(null))
    input.click()
  })
}
