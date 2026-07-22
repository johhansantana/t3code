import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as DesktopConfig from "../app/DesktopConfig.ts";
import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import {
  getShellCommandStatusEffect,
  installShellCommandEffect,
  uninstallShellCommandEffect,
} from "../ipc/methods/shellCommand.ts";
import { SHELL_COMMAND_MARKER, resolveShellCommandPath } from "./shellCommandInstall.ts";

function makeLayer(input: { readonly baseDir: string; readonly platform: NodeJS.Platform }) {
  const environmentLayer = DesktopEnvironment.layer({
    dirname: "/repo/apps/desktop/src",
    homeDirectory: input.baseDir,
    platform: input.platform,
    processArch: "arm64",
    appVersion: "0.0.28",
    appPath: "/repo",
    isPackaged: true,
    resourcesPath: "/missing/resources",
    runningUnderArm64Translation: false,
  }).pipe(
    Layer.provide(
      Layer.mergeAll(NodeServices.layer, DesktopConfig.layerTest({ T3CODE_HOME: input.baseDir })),
    ),
  );

  return environmentLayer.pipe(Layer.provideMerge(NodeServices.layer));
}

const withShellCommandHome = <A, E, R>(
  platform: NodeJS.Platform,
  effect: Effect.Effect<A, E, R | DesktopEnvironment.DesktopEnvironment | FileSystem.FileSystem>,
) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const baseDir = yield* fileSystem.makeTempDirectoryScoped({
      prefix: "t3-shell-command-test-",
    });
    return yield* effect.pipe(Effect.provide(makeLayer({ baseDir, platform })));
  }).pipe(Effect.provide(NodeServices.layer), Effect.scoped);

describe("shellCommand install/uninstall", () => {
  it.effect("installs an executable managed shim and reports PATH status", () =>
    withShellCommandHome(
      "darwin",
      Effect.gen(function* () {
        const environment = yield* DesktopEnvironment.DesktopEnvironment;
        const fileSystem = yield* FileSystem.FileSystem;
        const installDir = `${environment.homeDirectory}/.local/bin`;
        const execPath = "/Applications/T3 Code (Alpha).app/Contents/MacOS/T3 Code (Alpha)";

        const before = yield* getShellCommandStatusEffect({ pathEnv: "/usr/bin" });
        assert.isFalse(before.installed);
        assert.isFalse(before.onPath);

        const installed = yield* installShellCommandEffect({
          execPath,
          pathEnv: `${installDir}:/usr/bin`,
        });
        assert.isTrue(installed.ok);
        assert.isTrue(installed.status.installed);
        assert.isTrue(installed.status.onPath);
        assert.equal(installed.status.path, resolveShellCommandPath(environment.homeDirectory));

        const contents = yield* fileSystem.readFileString(installed.status.path!);
        assert.include(contents, SHELL_COMMAND_MARKER);
        assert.include(contents, "open -na '/Applications/T3 Code (Alpha).app'");

        const reinstall = yield* installShellCommandEffect({
          execPath,
          pathEnv: `${installDir}:/usr/bin`,
        });
        assert.isTrue(reinstall.ok);

        const removed = yield* uninstallShellCommandEffect({
          pathEnv: `${installDir}:/usr/bin`,
        });
        assert.isTrue(removed.ok);
        assert.isFalse(removed.status.installed);
        assert.isFalse(
          yield* fileSystem.exists(resolveShellCommandPath(environment.homeDirectory)),
        );
      }),
    ),
  );

  it.effect("refuses to overwrite or delete a foreign t3c", () =>
    withShellCommandHome(
      "linux",
      Effect.gen(function* () {
        const environment = yield* DesktopEnvironment.DesktopEnvironment;
        const fileSystem = yield* FileSystem.FileSystem;
        const commandPath = resolveShellCommandPath(environment.homeDirectory);
        yield* fileSystem.makeDirectory(`${environment.homeDirectory}/.local/bin`, {
          recursive: true,
        });
        yield* fileSystem.writeFileString(commandPath, "#!/bin/sh\necho foreign\n");

        const install = yield* installShellCommandEffect({
          execPath: "/opt/t3code/t3code",
          pathEnv: "/usr/bin",
        });
        assert.isFalse(install.ok);
        assert.include(install.error ?? "", "different t3c");

        const uninstall = yield* uninstallShellCommandEffect({ pathEnv: "/usr/bin" });
        assert.isFalse(uninstall.ok);
        assert.include(uninstall.error ?? "", "not installed by T3 Code");
        assert.isTrue(yield* fileSystem.exists(commandPath));
      }),
    ),
  );

  it.effect("returns unsupported on Windows", () =>
    withShellCommandHome(
      "win32",
      Effect.gen(function* () {
        const status = yield* getShellCommandStatusEffect();
        assert.isFalse(status.supported);

        const install = yield* installShellCommandEffect({
          execPath: "C:\\T3\\t3code.exe",
        });
        assert.isFalse(install.ok);
        assert.isFalse(install.status.supported);
      }),
    ),
  );
});
