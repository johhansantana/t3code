import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ModelSelection, ProjectId, ServerProvider } from "@t3tools/contracts";

import { stackedThreadToast, toastManager } from "./components/ui/toast";
import {
  findProjectByPath,
  inferProjectTitleFromPath,
  isExplicitRelativeProjectPath,
  isUnsupportedWindowsProjectPath,
  resolveProjectPathForDispatch,
} from "./lib/projectPaths";
import { newProjectId } from "./lib/utils";

/** Shows the standard "Failed to open project" error toast for a caught error. */
function showOpenProjectError(error: unknown): void {
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title: "Failed to open project",
      description: error instanceof Error ? error.message : "An error occurred.",
    }),
  );
}

/** Dependencies for {@link openWorkspacePath}, injected so it stays testable. */
export type OpenWorkspacePathInput = {
  readonly rawCwd: string;
  readonly environmentId: EnvironmentId;
  readonly platform: string;
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly resolveDefaultModelSelection: (
    providers: ReadonlyArray<ServerProvider>,
    stored: ModelSelection | null,
  ) => ModelSelection | null;
  readonly createProject: (input: {
    readonly environmentId: EnvironmentId;
    readonly input: {
      readonly projectId: ProjectId;
      readonly title: string;
      readonly workspaceRoot: string;
      readonly createWorkspaceRootIfMissing: true;
      readonly defaultModelSelection: ModelSelection | null;
    };
  }) => Promise<AtomCommandResult<unknown, unknown>>;
  readonly handleNewThread: (projectRef: ReturnType<typeof scopeProjectRef>) => Promise<void>;
};

/**
 * Opens the project at `rawCwd` in the given environment: validates the path,
 * then either opens a fresh chat in the matching existing project or creates a
 * new project and opens a chat in it. Surfaces failures as error toasts.
 */
export async function openWorkspacePath(input: OpenWorkspacePathInput): Promise<void> {
  const rawCwd = input.rawCwd.trim();
  if (rawCwd.length === 0) {
    return;
  }

  if (isUnsupportedWindowsProjectPath(rawCwd, input.platform)) {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: "Failed to open project",
        description: "Windows-style paths are only supported on Windows.",
      }),
    );
    return;
  }

  if (isExplicitRelativeProjectPath(rawCwd)) {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: "Failed to open project",
        description: "Open-from-terminal paths must be absolute.",
      }),
    );
    return;
  }

  const cwd = resolveProjectPathForDispatch(rawCwd, null);
  if (cwd.length === 0) {
    return;
  }

  const existing = findProjectByPath(
    input.projects.filter((project) => project.environmentId === input.environmentId),
    cwd,
  );
  if (existing) {
    // `t3c` on a known project always opens a fresh chat rather than resuming
    // its most recent thread.
    const navigationResult = await settlePromise(() =>
      input.handleNewThread(scopeProjectRef(existing.environmentId, existing.id)),
    );
    if (navigationResult._tag === "Failure") {
      showOpenProjectError(squashAtomCommandFailure(navigationResult));
    }
    return;
  }

  const projectId = newProjectId();
  const createResult = await input.createProject({
    environmentId: input.environmentId,
    input: {
      projectId,
      title: inferProjectTitleFromPath(cwd),
      workspaceRoot: cwd,
      createWorkspaceRootIfMissing: true,
      defaultModelSelection: input.resolveDefaultModelSelection(input.providers, null),
    },
  });
  if (createResult._tag === "Failure") {
    if (!isAtomCommandInterrupted(createResult)) {
      showOpenProjectError(squashAtomCommandFailure(createResult));
    }
    return;
  }

  const navigationResult = await settlePromise(() =>
    input.handleNewThread(scopeProjectRef(input.environmentId, projectId)),
  );
  if (navigationResult._tag === "Failure") {
    showOpenProjectError(squashAtomCommandFailure(navigationResult));
  }
}
