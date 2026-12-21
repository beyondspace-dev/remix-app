const URL_SOURCE = /^(?:\/|[a-z][a-z\d+.-]*:)/i;

/** Turns a path under `resources/` or the URL of an imported file into a URL. */
export function createSourceUrl(
  resourceUrl: (path: string) => string,
): (source: string) => string {
  return (source) =>
    URL_SOURCE.test(source)
      ? new URL(source, resourceUrl("")).href
      : resourceUrl(source);
}
