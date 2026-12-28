/** What a table keeps under a name, which is nothing for one such as "constructor" that every object carries. */
export function own<T>(table: Record<string, T>, name: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(table, name) ? table[name] : undefined
}
