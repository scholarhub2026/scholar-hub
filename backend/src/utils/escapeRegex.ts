/** Make user-typed search text safe to put in a RegExp ("(" alone would throw). */
export const escapeRegex = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
