import type { RemixProjectManifest } from "@remixapp/sdk";

export async function loadStyles(
  target: Document,
  baseUrl: string,
  manifest: RemixProjectManifest,
): Promise<void> {
  const links = manifest.styles.map((stylePath) => {
    const link = target.createElement("link");
    link.rel = "stylesheet";
    const url=new URL(stylePath,baseUrl);
    url.searchParams.set("remixReload",String(Date.now()));
    link.href=url.href;
    return link;
  });

  await Promise.all(
    links.map(
      (link) =>
        new Promise<void>((resolve, reject) => {
          link.addEventListener("load", () => resolve(), { once: true });
          link.addEventListener(
            "error",
            () =>
              reject(new Error(`Failed to load project style: ${link.href}`)),
            { once: true },
          );
          target.head.append(link);
        }),
    ),
  );
}
