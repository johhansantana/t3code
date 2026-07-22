import { assert, describe, it } from "@effect/vitest";

import { OPEN_WORKSPACE_PATH_FLAG } from "../app/projectPathArg.ts";
import {
  SHELL_COMMAND_MARKER,
  buildShellCommandShim,
  isInstallDirOnPath,
  isManagedShellCommandShim,
  isShellCommandPlatformSupported,
  resolveMacAppBundlePath,
  resolveShellCommandInstallDir,
  resolveShellCommandLaunchTarget,
  resolveShellCommandPath,
  shellSingleQuote,
} from "./shellCommandInstall.ts";

describe("shellCommandInstall helpers", () => {
  it("resolves ~/.local/bin/t3c under the home directory", () => {
    assert.equal(resolveShellCommandInstallDir("/Users/alice"), "/Users/alice/.local/bin");
    assert.equal(resolveShellCommandPath("/Users/alice/"), "/Users/alice/.local/bin/t3c");
  });

  it("supports only darwin and linux", () => {
    assert.isTrue(isShellCommandPlatformSupported("darwin"));
    assert.isTrue(isShellCommandPlatformSupported("linux"));
    assert.isFalse(isShellCommandPlatformSupported("win32"));
  });

  it("walks up to the enclosing .app bundle on macOS", () => {
    assert.equal(
      resolveMacAppBundlePath("/Applications/T3 Code (Alpha).app/Contents/MacOS/T3 Code (Alpha)"),
      "/Applications/T3 Code (Alpha).app",
    );
    assert.equal(resolveMacAppBundlePath("/usr/local/bin/electron"), null);
  });

  it("resolves mac app and linux binary launch targets", () => {
    assert.deepEqual(
      resolveShellCommandLaunchTarget({
        platform: "darwin",
        execPath: "/Apps/T3 Code.app/Contents/MacOS/T3 Code",
      }),
      { kind: "mac-app", appPath: "/Apps/T3 Code.app" },
    );
    assert.deepEqual(
      resolveShellCommandLaunchTarget({
        platform: "linux",
        execPath: "/opt/t3code/t3code",
      }),
      { kind: "binary", execPath: "/opt/t3code/t3code" },
    );
    assert.equal(
      resolveShellCommandLaunchTarget({
        platform: "win32",
        execPath: "C:\\T3\\t3code.exe",
      }),
      null,
    );
  });

  it("quotes paths for the shell", () => {
    assert.equal(shellSingleQuote("/tmp/plain"), "'/tmp/plain'");
    assert.equal(shellSingleQuote("/tmp/o'brian"), `'/tmp/o'\\''brian'`);
  });

  it("builds a macOS open shim with the marker and open-path flag", () => {
    const shim = buildShellCommandShim({
      platform: "darwin",
      execPath: "/Applications/T3 Code (Alpha).app/Contents/MacOS/T3 Code (Alpha)",
    });
    assert.isNotNull(shim);
    assert.include(shim!, "#!/bin/sh");
    assert.include(shim!, SHELL_COMMAND_MARKER);
    assert.include(shim!, "open -na '/Applications/T3 Code (Alpha).app'");
    assert.include(shim!, `${OPEN_WORKSPACE_PATH_FLAG}="$dir"`);
    assert.isTrue(isManagedShellCommandShim(shim!));
  });

  it("builds a linux exec shim", () => {
    const shim = buildShellCommandShim({
      platform: "linux",
      execPath: "/opt/t3code/t3code",
    });
    assert.isNotNull(shim);
    assert.include(shim!, "exec '/opt/t3code/t3code'");
    assert.include(shim!, `${OPEN_WORKSPACE_PATH_FLAG}="$dir"`);
  });

  it("rejects foreign shim content", () => {
    assert.isFalse(isManagedShellCommandShim("#!/bin/sh\necho hi\n"));
  });

  it("detects whether the install dir is on PATH", () => {
    assert.isTrue(
      isInstallDirOnPath("/Users/alice/.local/bin", "/usr/bin:/Users/alice/.local/bin"),
    );
    assert.isFalse(isInstallDirOnPath("/Users/alice/.local/bin", "/usr/bin:/usr/local/bin"));
    assert.isFalse(isInstallDirOnPath("/Users/alice/.local/bin", undefined));
  });
});
