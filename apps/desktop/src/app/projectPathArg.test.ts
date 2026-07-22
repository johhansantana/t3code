import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import {
  OPEN_WORKSPACE_PATH_FLAG,
  extractOpenWorkspacePathArg,
  parseOpenWorkspacePathFromArgv,
} from "./projectPathArg.ts";

describe("extractOpenWorkspacePathArg", () => {
  it("returns null when the flag is missing", () => {
    assert.equal(extractOpenWorkspacePathArg(["electron", "."]), null);
  });

  it("parses --t3-open-path=value", () => {
    assert.equal(
      extractOpenWorkspacePathArg(["electron", `${OPEN_WORKSPACE_PATH_FLAG}=/tmp/project`]),
      "/tmp/project",
    );
  });

  it("parses --t3-open-path value", () => {
    assert.equal(
      extractOpenWorkspacePathArg(["electron", OPEN_WORKSPACE_PATH_FLAG, "/tmp/project"]),
      "/tmp/project",
    );
  });

  it("returns null for empty values", () => {
    assert.equal(extractOpenWorkspacePathArg(["electron", `${OPEN_WORKSPACE_PATH_FLAG}=`]), null);
    assert.equal(extractOpenWorkspacePathArg(["electron", OPEN_WORKSPACE_PATH_FLAG, "   "]), null);
  });
});

describe("parseOpenWorkspacePathFromArgv", () => {
  it.effect("resolves absolute and relative directories", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* fileSystem.makeTempDirectoryScoped();
      const nested = path.join(root, "repo");
      yield* fileSystem.makeDirectory(nested);

      const absolute = yield* parseOpenWorkspacePathFromArgv(
        ["electron", `${OPEN_WORKSPACE_PATH_FLAG}=${nested}`],
        root,
      );
      assert.equal(absolute, nested);

      const relative = yield* parseOpenWorkspacePathFromArgv(
        ["electron", `${OPEN_WORKSPACE_PATH_FLAG}=repo`],
        root,
      );
      assert.equal(relative, nested);

      const missing = yield* parseOpenWorkspacePathFromArgv(
        ["electron", `${OPEN_WORKSPACE_PATH_FLAG}=missing`],
        root,
      );
      assert.equal(missing, null);

      const absentFlag = yield* parseOpenWorkspacePathFromArgv(["electron", "."], root);
      assert.equal(absentFlag, null);
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
