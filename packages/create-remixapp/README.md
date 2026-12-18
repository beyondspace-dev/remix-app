# @remixapp/create

Create a remixApp project from the template bundled with this package.

```sh
npm create @remixapp@latest
```

Choose a name, initial project version and template. Press Enter at the template prompt to use vanilla TypeScript. To start a Svelte project without prompts, run:

```sh
npm create @remixapp@latest -- --name my-room --version 0.1.0 --template svelte
cd my-room
npm run dev
```

Use `npm run build` to generate `dist/my-room-0.1.0.remixprj`. See the [Korean tutorial](https://github.com/beyondspace-dev/remix-app/tree/main/docs/getting-started/locker) for Android installation and field operation.

## Options

- `-n, --name <name>`: project name and target directory
- `-v, --version <version>`: initial project version
- `-t, --template <template>`: `vanilla` (default), `svelte` (Svelte 5), `phone` (interactive phone keypad), or `mqtt` (native MQTT with Host-editable `brokerUrl`/`roomId` constants)
- `-f, --force`: use an existing directory without confirmation
- `-h, --help`: display help

Names are trimmed, converted to lowercase, and whitespace is replaced with dashes. The project is created under the normalized name in the current working directory. Existing unrelated files are preserved, and Git is not initialized.

## License

The generator is licensed under Apache-2.0. Files copied from `template-default` into generated projects are licensed under 0BSD, allowing generated applications to adopt any license.
