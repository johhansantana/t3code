import type { DesktopShellCommandStatus } from "@t3tools/contracts";
import { useCallback, useEffect, useState } from "react";

import { useClientSettings, useUpdateClientSettings } from "../../hooks/useSettings";
import { isLinuxPlatform, isMacPlatform } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

const AUTO_SETTLE_MIN_DAYS = 1;
const AUTO_SETTLE_MAX_DAYS = 90;
const AUTO_SETTLE_DEFAULT_DAYS = 3;
const PATH_EXPORT_HINT = 'export PATH="$HOME/.local/bin:$PATH"';
const CODE_CLASS = "rounded bg-muted px-1 py-0.5 font-mono text-[11px]";

function isUnixDesktopShellCommandAvailable(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = window.desktopBridge;
  if (!bridge || typeof bridge.installShellCommand !== "function") return false;
  // Gate the row to the platforms the main process actually supports
  // (`isShellCommandPlatformSupported` → darwin/linux); `status.supported`
  // from the bridge remains the authority for enabling the button.
  return isMacPlatform(navigator.platform) || isLinuxPlatform(navigator.platform);
}

function formatShellCommandStatus(status: DesktopShellCommandStatus): string {
  if (!status.installed || status.path === null) {
    return "Not installed";
  }
  if (!status.onPath) {
    return `Installed at ${status.path} (not on PATH)`;
  }
  return `Installed at ${status.path}`;
}

function ShellCommandInstallRow() {
  const [status, setStatus] = useState<DesktopShellCommandStatus | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshStatus = useCallback(() => {
    const bridge = window.desktopBridge;
    if (!bridge || typeof bridge.getShellCommandStatus !== "function") return;
    void bridge
      .getShellCommandStatus()
      .then((next) => {
        setStatus(next);
      })
      .catch(() => {
        setStatus(null);
      });
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  const runAction = useCallback((action: "install" | "uninstall") => {
    const bridge = window.desktopBridge;
    if (!bridge) return;
    const invoke = action === "install" ? bridge.installShellCommand : bridge.uninstallShellCommand;
    if (typeof invoke !== "function") return;
    const errorTitle = action === "install" ? "Could not install t3c" : "Could not uninstall t3c";

    setBusy(true);
    void invoke()
      .then((result) => {
        setStatus(result.status);
        if (!result.ok) {
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: errorTitle,
              description: result.error ?? "Unknown error.",
            }),
          );
          return;
        }
        toastManager.add(
          stackedThreadToast({
            type: "success",
            title: action === "install" ? "Installed t3c" : "Uninstalled t3c",
            description:
              action === "install" && result.status.path
                ? result.status.onPath
                  ? `Available as t3c (${result.status.path}).`
                  : `Installed at ${result.status.path}. Add it to PATH: ${PATH_EXPORT_HINT}`
                : undefined,
          }),
        );
      })
      .catch((error: unknown) => {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: action === "install" ? "Could not install t3c" : "Could not uninstall t3c",
            description: error instanceof Error ? error.message : "Request failed.",
          }),
        );
      })
      .finally(() => {
        setBusy(false);
      });
  }, []);

  const installed = status?.installed === true;
  const description = (
    <>
      Adds a <code className={CODE_CLASS}>t3c</code> command so you can open the current folder from
      a terminal (<code className={CODE_CLASS}>t3c</code> or{" "}
      <code className={CODE_CLASS}>t3c /path</code>).
      {installed && status?.onPath === false ? (
        <>
          {" "}
          Add <code className={CODE_CLASS}>{PATH_EXPORT_HINT}</code> to your shell profile.
        </>
      ) : null}
    </>
  );

  return (
    <SettingsRow
      title="Install t3c command"
      description={description}
      status={status ? formatShellCommandStatus(status) : "Checking…"}
      control={
        <Button
          size="sm"
          variant={installed ? "outline" : "default"}
          disabled={busy || status === null || status.supported === false}
          onClick={() => runAction(installed ? "uninstall" : "install")}
        >
          {busy ? "Working…" : installed ? "Uninstall" : "Install"}
        </Button>
      }
    />
  );
}

function AutoSettleDaysInput({
  value,
  onCommit,
}: {
  value: number;
  onCommit: (days: number) => void;
}) {
  // Local draft so the field can be emptied mid-edit; the setting only moves
  // on valid input and snaps back to the persisted value on blur.
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  return (
    <Input
      type="number"
      min={AUTO_SETTLE_MIN_DAYS}
      max={AUTO_SETTLE_MAX_DAYS}
      className="w-full sm:w-24"
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
        // Number(), not parseInt: "3.5" must be rejected (not truncated to a
        // committed 3 while the field shows 3.5) — commit only when the
        // persisted value matches the displayed one.
        const parsed = Number(event.target.value);
        if (
          Number.isInteger(parsed) &&
          parsed >= AUTO_SETTLE_MIN_DAYS &&
          parsed <= AUTO_SETTLE_MAX_DAYS
        ) {
          onCommit(parsed);
        }
      }}
      onBlur={() => setDraft(String(value))}
      aria-label="Days of inactivity before auto-settle"
    />
  );
}

export function BetaSettingsPanel() {
  const sidebarV2Enabled = useClientSettings((settings) => settings.sidebarV2Enabled);
  const sidebarAutoSettleAfterDays = useClientSettings(
    (settings) => settings.sidebarAutoSettleAfterDays,
  );
  const updateSettings = useUpdateClientSettings();
  const showShellCommandRow = isUnixDesktopShellCommandAvailable();

  return (
    <SettingsPageContainer>
      <SettingsSection title="Beta features">
        <SettingsRow
          title="Sidebar v2"
          description="One flat thread list in creation order. Active work renders as rich cards; settled threads collapse to compact rows. Settling requires an up-to-date server — on older servers threads simply stay active. Switch back any time."
          control={
            <Switch
              checked={sidebarV2Enabled}
              onCheckedChange={(checked) => updateSettings({ sidebarV2Enabled: Boolean(checked) })}
              aria-label="Enable the sidebar v2 beta"
            />
          }
        />
        {sidebarV2Enabled ? (
          <>
            <SettingsRow
              title="Auto-settle inactive threads"
              description="Threads with no activity for this long settle automatically. Threads on merged or closed PRs always settle."
              control={
                <Switch
                  checked={sidebarAutoSettleAfterDays !== null}
                  onCheckedChange={(checked) =>
                    updateSettings({
                      sidebarAutoSettleAfterDays: checked ? AUTO_SETTLE_DEFAULT_DAYS : null,
                    })
                  }
                  aria-label="Auto-settle inactive threads"
                />
              }
            />
            {sidebarAutoSettleAfterDays !== null ? (
              <SettingsRow
                title="Days of inactivity before auto-settle"
                description="Any new activity un-settles a thread automatically."
                control={
                  <AutoSettleDaysInput
                    value={sidebarAutoSettleAfterDays}
                    onCommit={(days) => updateSettings({ sidebarAutoSettleAfterDays: days })}
                  />
                }
              />
            ) : null}
          </>
        ) : null}
        {showShellCommandRow ? <ShellCommandInstallRow /> : null}
      </SettingsSection>
    </SettingsPageContainer>
  );
}
