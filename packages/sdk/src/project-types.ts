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
