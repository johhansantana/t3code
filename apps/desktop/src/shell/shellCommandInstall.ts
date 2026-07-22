import { OPEN_WORKSPACE_PATH_FLAG } from "../app/projectPathArg.ts";

export const SHELL_COMMAND_NAME = "t3c";
export const SHELL_COMMAND_MARKER = "# t3code-shell-command: t3c";

/** POSIX single-quotes a value so it is safe to interpolate into a shell script. */
export function shellSingleQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

export function resolveShellCommandInstallDir(homeDirectory: string): string {
  return `${homeDirectory.replace(/[/\\]+$/, "")}/.local/bin`;
}

export function resolveShellCommandPath(homeDirectory: string): string {
  return `${resolveShellCommandInstallDir(homeDirectory)}/${SHELL_COMMAND_NAME}`;
}

export function isShellCommandPlatformSupported(platform: NodeJS.Platform): boolean {
  return platform === "darwin" || platform === "linux";
}

/**
 * Walks up from an Electron execPath to the enclosing `.app` bundle on macOS.
 * Returns null when the path is not inside an app bundle.
 */
export function resolveMacAppBundlePath(execPath: string): string | null {
  const segments = execPath.split("/");
  // Use the innermost `.app` segment: the executable lives at
  // `<bundle>.app/Contents/MacOS/<exe>`, so an ancestor directory whose name
  // also ends in `.app` must not shadow the real bundle.
  const appIndex = segments.findLastIndex((segment) => segment.endsWith(".app"));
  if (appIndex < 0) {
    return null;
  }
  return segments.slice(0, appIndex + 1).join("/");
}

/**
 * Resolves how the shim should launch the app: the enclosing `.app` bundle on
 * macOS, the executable directly on Linux, or null on unsupported platforms.
 */
export function resolveShellCommandLaunchTarget(input: {
  readonly platform: NodeJS.Platform;
  readonly execPath: string;
}):
  | { readonly kind: "mac-app"; readonly appPath: string }
  | { readonly kind: "binary"; readonly execPath: string }
  | null {
  if (input.platform === "darwin") {
    const appPath = resolveMacAppBundlePath(input.execPath);
    if (appPath === null) {
      return null;
    }
    return { kind: "mac-app", appPath };
  }
  if (input.platform === "linux") {
    return { kind: "binary", execPath: input.execPath };
  }
  return null;
}

/**
 * Builds the `t3c` shell shim that resolves the caller's directory and launches
 * the app with `--t3-open-path`, or null when the platform is unsupported.
 */
export function buildShellCommandShim(input: {
  readonly platform: NodeJS.Platform;
  readonly execPath: string;
}): string | null {
  const target = resolveShellCommandLaunchTarget(input);
  if (target === null) {
    return null;
  }

  const openLine =
    target.kind === "mac-app"
      ? `exec open -na ${shellSingleQuote(target.appPath)} --args ${OPEN_WORKSPACE_PATH_FLAG}="$dir"`
      : `exec ${shellSingleQuote(target.execPath)} ${OPEN_WORKSPACE_PATH_FLAG}="$dir"`;

  return [
    "#!/bin/sh",
    SHELL_COMMAND_MARKER,
    'dir="$(cd "${1:-.}" && pwd)" || exit 1',
    openLine,
    "",
  ].join("\n");
}

/** True when `contents` is one of our managed shims (safe to overwrite/remove). */
export function isManagedShellCommandShim(contents: string): boolean {
  return contents.includes(SHELL_COMMAND_MARKER);
}

/** True when `installDir` appears as an entry in the given `PATH` value. */
export function isInstallDirOnPath(installDir: string, pathEnv: string | undefined): boolean {
  if (!pathEnv || pathEnv.length === 0) {
    return false;
  }
  const normalizedInstall = installDir.replace(/[/\\]+$/, "");
  return pathEnv.split(":").some((entry) => {
    const normalized = entry.trim().replace(/[/\\]+$/, "");
    return normalized.length > 0 && normalized === normalizedInstall;
  });
}
