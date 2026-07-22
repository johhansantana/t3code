import {
  DesktopShellCommandActionResultSchema,
  DesktopShellCommandStatusSchema,
  type DesktopShellCommandActionResult,
  type DesktopShellCommandStatus,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import {
  buildShellCommandShim,
  isInstallDirOnPath,
  isManagedShellCommandShim,
  isShellCommandPlatformSupported,
  resolveShellCommandInstallDir,
  resolveShellCommandPath,
} from "../../shell/shellCommandInstall.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";

const unsupportedStatus = (): DesktopShellCommandStatus => ({
  supported: false,
  installed: false,
  path: null,
  onPath: false,
});

/** Status describing a foreign (non-managed) file occupying the t3c path. */
const foreignShimStatus = (
  base: DesktopShellCommandStatus,
  commandPath: string,
): DesktopShellCommandStatus => ({ ...base, installed: true, path: commandPath });

/**
 * Reports whether the managed t3c shim is installed and reachable on PATH.
 * A file at the shim path that is NOT one of our managed shims is treated as
 * not installed, so it stays consistent with install/uninstall (which refuse
 * to touch foreign files) and the UI keeps offering "Install" rather than an
 * "Uninstall" that can only error.
 */
export const getShellCommandStatusEffect = Effect.fn("desktop.shellCommand.getStatus")(function* (
  options: {
    readonly pathEnv?: string | undefined;
  } = {},
) {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const fileSystem = yield* FileSystem.FileSystem;

  if (!isShellCommandPlatformSupported(environment.platform)) {
    return unsupportedStatus();
  }

  const installDir = resolveShellCommandInstallDir(environment.homeDirectory);
  const commandPath = resolveShellCommandPath(environment.homeDirectory);
  const exists = yield* fileSystem.exists(commandPath);
  const installed =
    exists && isManagedShellCommandShim(yield* fileSystem.readFileString(commandPath));
  const onPath = isInstallDirOnPath(installDir, options.pathEnv ?? process.env.PATH);

  return {
    supported: true,
    installed,
    path: installed ? commandPath : null,
    onPath,
  } satisfies DesktopShellCommandStatus;
});

export const installShellCommandEffect = Effect.fn("desktop.shellCommand.install")(function* (
  options: {
    readonly execPath?: string | undefined;
    readonly pathEnv?: string | undefined;
  } = {},
) {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const statusBase = yield* getShellCommandStatusEffect({ pathEnv: options.pathEnv });
  if (!statusBase.supported) {
    return {
      ok: false,
      status: statusBase,
      error: "Installing the t3c command is not supported on this platform.",
    } satisfies DesktopShellCommandActionResult;
  }

  const execPath = options.execPath ?? process.execPath;
  const shim = buildShellCommandShim({
    platform: environment.platform,
    execPath,
  });
  if (shim === null) {
    return {
      ok: false,
      status: statusBase,
      error: "Could not resolve the current app location for the t3c shim.",
    } satisfies DesktopShellCommandActionResult;
  }

  const installDir = resolveShellCommandInstallDir(environment.homeDirectory);
  const commandPath = resolveShellCommandPath(environment.homeDirectory);

  if (yield* fileSystem.exists(commandPath)) {
    const existing = yield* fileSystem.readFileString(commandPath);
    if (!isManagedShellCommandShim(existing)) {
      return {
        ok: false,
        status: foreignShimStatus(statusBase, commandPath),
        error: `A different t3c already exists at ${commandPath}. Remove it first.`,
      } satisfies DesktopShellCommandActionResult;
    }
  }

  yield* fileSystem.makeDirectory(installDir, { recursive: true });

  const tempPath = path.join(installDir, `.t3c.${process.pid}.tmp`);
  yield* fileSystem.writeFileString(tempPath, shim);
  yield* fileSystem.chmod(tempPath, 0o755);
  yield* fileSystem.rename(tempPath, commandPath);

  const status = yield* getShellCommandStatusEffect({ pathEnv: options.pathEnv });
  return { ok: true, status } satisfies DesktopShellCommandActionResult;
});

export const uninstallShellCommandEffect = Effect.fn("desktop.shellCommand.uninstall")(function* (
  options: {
    readonly pathEnv?: string | undefined;
  } = {},
) {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const fileSystem = yield* FileSystem.FileSystem;

  const statusBase = yield* getShellCommandStatusEffect({ pathEnv: options.pathEnv });
  if (!statusBase.supported) {
    return {
      ok: false,
      status: statusBase,
      error: "Uninstalling the t3c command is not supported on this platform.",
    } satisfies DesktopShellCommandActionResult;
  }

  const commandPath = resolveShellCommandPath(environment.homeDirectory);
  if (!(yield* fileSystem.exists(commandPath))) {
    return {
      ok: true,
      status: {
        ...statusBase,
        installed: false,
        path: null,
      },
    } satisfies DesktopShellCommandActionResult;
  }

  const existing = yield* fileSystem.readFileString(commandPath);
  if (!isManagedShellCommandShim(existing)) {
    return {
      ok: false,
      status: foreignShimStatus(statusBase, commandPath),
      error: `Refusing to remove ${commandPath} because it was not installed by T3 Code.`,
    } satisfies DesktopShellCommandActionResult;
  }

  yield* fileSystem.remove(commandPath);
  const status = yield* getShellCommandStatusEffect({ pathEnv: options.pathEnv });
  return { ok: true, status } satisfies DesktopShellCommandActionResult;
});

export const getShellCommandStatus = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.GET_SHELL_COMMAND_STATUS_CHANNEL,
  payload: Schema.Void,
  result: DesktopShellCommandStatusSchema,
  handler: Effect.fn("desktop.ipc.shellCommand.getStatus")(function* () {
    return yield* getShellCommandStatusEffect();
  }),
});

export const installShellCommand = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.INSTALL_SHELL_COMMAND_CHANNEL,
  payload: Schema.Void,
  result: DesktopShellCommandActionResultSchema,
  handler: Effect.fn("desktop.ipc.shellCommand.install")(function* () {
    return yield* installShellCommandEffect();
  }),
});

export const uninstallShellCommand = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.UNINSTALL_SHELL_COMMAND_CHANNEL,
  payload: Schema.Void,
  result: DesktopShellCommandActionResultSchema,
  handler: Effect.fn("desktop.ipc.shellCommand.uninstall")(function* () {
    return yield* uninstallShellCommandEffect();
  }),
});
