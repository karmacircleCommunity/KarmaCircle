/**
 * An `ILIKE` pattern for "contains this text": `%`, `_` and `\` in the term
 * match themselves.
 */
export const containsPattern = (term: string) =>
  `%${term.replace(/[\\%_]/g, "\\$&")}%`;
