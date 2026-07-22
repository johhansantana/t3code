import * as FileSystem from "effect/FileSystem";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";

export const OPEN_WORKSPACE_PATH_FLAG = "--t3-open-path";

/**
 * Reads `--t3-open-path=<dir>` or `--t3-open-path <dir>` from an argv list
 * (cold-start `process.argv` or Electron `second-instance` commandLine).
 * Returns the raw path argument, or `null` when the flag is missing/empty.
 */
export function extractOpenWorkspacePathArg(argv: readonly string[]): string | null {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined) continue;

    if (arg === OPEN_WORKSPACE_PATH_FLAG) {
      const value = argv[index + 1]?.trim() ?? "";
      return value.length > 0 ? value : null;
    }

    if (arg.startsWith(`${OPEN_WORKSPACE_PATH_FLAG}=`)) {
      const value = arg.slice(OPEN_WORKSPACE_PATH_FLAG.length + 1).trim();
      return value.length > 0 ? value : null;
    }
  }

  return null;
}

/**
 * Resolves a raw open-workspace path to an absolute directory.
 * Relative paths resolve against `cwd` when provided, otherwise `process.cwd()`.
 */
const resolveOpenWorkspaceDirectory = Effect.fn("desktop.resolveOpenWorkspaceDirectory")(function* (
  rawPath: string,
  cwd?: string,
) {
  const path = yield* Path.Path;
  const fileSystem = yield* FileSystem.FileSystem;
  const absolutePath = path.resolve(cwd ?? process.cwd(), rawPath.trim());
  const exists = yield* fileSystem.exists(absolutePath).pipe(Effect.orElseSucceed(() => false));
  if (!exists) {
    return null as string | null;
  }
  const stat = yield* fileSystem.stat(absolutePath).pipe(Effect.option);
  if (stat._tag === "None" || stat.value.type !== "Directory") {
    return null as string | null;
  }
  return absolutePath;
});

/**
 * Parses argv and resolves to an absolute directory path, or `null`.
 */
export const parseOpenWorkspacePathFromArgv = Effect.fn("desktop.parseOpenWorkspacePathFromArgv")(
  function* (argv: readonly string[], cwd?: string) {
    const rawPath = extractOpenWorkspacePathArg(argv);
    if (rawPath === null) {
      return null as string | null;
    }
    return yield* resolveOpenWorkspaceDirectory(rawPath, cwd);
  },
);
