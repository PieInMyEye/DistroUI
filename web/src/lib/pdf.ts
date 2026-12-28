/** Return whether a file name or URL names a PDF document. */
export function isPdfFileName(name: string): boolean {
  const [pathAndQuery = ''] = name.split('#', 1);
  const [path = '', query] = pathAndQuery.split('?', 2);
  if (/\.pdf$/i.test(path)) return true;
  if (!query) return false;
  // Bundle download URLs often carry the actual name in `?name=` while
  // the path is only an endpoint such as `/local/file`.
  return [...new URLSearchParams(query).values()].some((value) =>
    /\.pdf$/i.test(value),
  );
}
