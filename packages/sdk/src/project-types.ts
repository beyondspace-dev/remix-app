declare global {
  /**
   * Types of the current project, filled in by the `.remix/types.d.ts` file
   * that the CLI generates. Parts that are missing accept any string.
   */
  interface RemixProjectTypes {}
}

/** Path of a file under `resources/`, relative to that directory. */
export type RemixResourcePath = RemixProjectTypes extends {
  resources: infer Path extends string;
}
  ? Path
  : string;

/**
 * A path under `resources/`, or the URL of an imported file.
 *
 * Written-out text has to be an existing path or look like a URL. Values that
 * are only known to be strings, such as imported URLs, are accepted as they are.
 */
export type RemixSource<Source extends string = string> =
  | RemixResourcePath
  | ((string extends Source
      ? Source
      : Source extends `/${string}` | `${string}:${string}`
        ? Source
        : RemixResourcePath) &
      Source);

type ConstantText<Definition> = Definition extends {
  type: "select";
  options: ReadonlyArray<infer Option>;
}
  ? (Option extends { value: infer Value extends string }
      ? Value
      : Extract<Option, string>) | EmptyText<Definition>
  : Definition extends { type: "boolean" }
    ? "true" | "false" | EmptyText<Definition>
    : string;

type EmptyText<Definition> = Definition extends { allowEmpty: false }
  ? never
  : "";

type ConstantValue<Definition> =
  | ConstantText<Definition>
  | (Definition extends { default: string } | { required: true }
      ? never
      : undefined);

/** Values that a project can read for the constants in its config. */
export type RemixConstantValues<Config> = Config extends {
  constants?: infer Definitions;
}
  ? string extends keyof NonNullable<Definitions>
    ? Readonly<Record<string, string>>
    : {
        readonly [Id in keyof NonNullable<Definitions>]: ConstantValue<
          NonNullable<Definitions>[Id]
        >;
      }
  : {};
