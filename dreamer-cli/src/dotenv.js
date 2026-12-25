/**
 * Writes KEY=value lines the common dotenv parsers read back unchanged.
 * Single quotes are literal, so they're the first choice; backticks are the
 * way out for a value with both kinds of quotes.
 */
export function formatDotenv(variables) {
  const unsupported = []
  let text = ''
  for (const { key, value } of variables) {
    const quoted = quote(value)
    if (quoted === null) unsupported.push(key)
    else text += `${key}=${quoted}\n`
  }
  return { text, unsupported }
}

function quote(value) {
  if (/^[\w./:@%+,=~^-]*$/.test(value)) return value
  for (const mark of ["'", '`']) if (!value.includes(mark)) return mark + value + mark
  // Inside double quotes only \n and \r are special.
  if (!value.includes('"') && !/\\[nr]/.test(value)) return `"${value}"`
  return null
}
