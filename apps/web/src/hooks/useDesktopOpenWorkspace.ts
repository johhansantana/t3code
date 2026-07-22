import { useAtomValue } from "@effect/atom-react";
import { useEffect, useRef, useState } from "react";

import { useNewThreadHandler } from "./useHandleNewThread";
import { resolveDefaultProviderModelSelection } from "../providerInstances";
import { openWorkspacePath } from "../openWorkspacePath";
import { projectEnvironment } from "../state/projects";
import { usePrimaryEnvironment } from "../state/environments";
import { useProjects } from "../state/entities";
import { primaryServerProvidersAtom } from "../state/server";
import { useAtomCommand } from "../state/use-atom-command";

/**
 * Subscribes to desktop `--t3-open-path` / second-instance IPC and opens
 * (or creates) the matching project in the primary local environment.
 */
export function useDesktopOpenWorkspace(): void {
  const createProject = useAtomCommand(projectEnvironment.create, {
    reportFailure: false,
  });
  const handleNewThread = useNewThreadHandler();
  const primaryEnvironment = usePrimaryEnvironment();
  const projects = useProjects();
  const providers = useAtomValue(primaryServerProvidersAtom);
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const handledPathRef = useRef<string | null>(null);

  // Snapshot the latest reactive values so the rare open-workspace event reads
  // current data without adding them to the effect's dependency list.
  const latestValues = {
    createProject,
    handleNewThread,
    primaryEnvironment,
    projects,
    providers,
  };
  const latestRef = useRef(latestValues);
  latestRef.current = latestValues;

  useEffect(() => {
    const onOpenWorkspace = window.desktopBridge?.onOpenWorkspace;
    if (typeof onOpenWorkspace !== "function") {
      return;
    }

    return onOpenWorkspace((path) => {
      setPendingPath(path);
    });
  }, []);

  useEffect(() => {
    if (pendingPath === null) {
      return;
    }
    if (handledPathRef.current === pendingPath) {
      // Duplicate request for the in-flight path; drop it so `pendingPath` never
      // stays stuck equal to a path we've already handled (a stuck value makes a
      // later identical `t3c <same-path>` a no-op React state update).
      setPendingPath(null);
      return;
    }

    const latest = latestRef.current;
    const environment = latest.primaryEnvironment;
    const environmentId = environment?.environmentId;
    if (!environmentId || environment.connection.phase !== "connected") {
      return;
    }

    // Dedupe only while the open is in flight; clear afterwards so the user can
    // re-open the same folder later (`t3c <same-path>` again should re-navigate).
    handledPathRef.current = pendingPath;
    const path = pendingPath;
    setPendingPath(null);

    void openWorkspacePath({
      rawCwd: path,
      environmentId,
      platform:
        latest.primaryEnvironment?.serverConfig?.environment.platform.os ?? navigator.platform,
      projects: latest.projects,
      providers: latest.providers,
      resolveDefaultModelSelection: resolveDefaultProviderModelSelection,
      createProject: latest.createProject,
      handleNewThread: latest.handleNewThread,
    }).finally(() => {
      if (handledPathRef.current === path) {
        handledPathRef.current = null;
      }
    });
  }, [pendingPath, primaryEnvironment]);
}
