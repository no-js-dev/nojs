/**
 * @jest-environment node
 */
import { buildPackageTable, parseTag } from "../scripts/table.js";

const FILES = ["no.js", "no.js.map"];
const digests = { "no.js": "a", "no.js.map": "b" };
const release = (tag, files = digests) => ({ tag, files });

describe("cdn version table", () => {
  test("compares versions as numbers, whatever the tag order", () => {
    const { aliases } = buildPackageTable(
      ["v1.10.0", "v1.9.0", "v1.9.10", "v1.9.2", "v10.0.0", "v2.3.4"].map((tag) => release(tag)),
      FILES,
    );
    expect(aliases).toEqual({
      "1.9": "1.9.10",
      "1.10": "1.10.0",
      1: "1.10.0",
      "2.3": "2.3.4",
      2: "2.3.4",
      "10.0": "10.0.0",
      10: "10.0.0",
      latest: "10.0.0",
    });
  });

  test("a pre-release is served by its exact version and never by an alias", () => {
    const { versions, aliases } = buildPackageTable(
      ["v1.12.0", "v1.12.1-rc.1", "v9.0.0-beta.1"].map((tag) => release(tag)),
      FILES,
    );
    expect(Object.keys(versions)).toEqual(["1.12.0", "1.12.1-rc.1", "9.0.0-beta.1"]);
    expect(aliases).toEqual({ "1.12": "1.12.0", 1: "1.12.0", latest: "1.12.0" });
  });

  test("a late patch of an old line does not move latest", () => {
    const { aliases } = buildPackageTable(["v1.12.0", "v1.11.1"].map((tag) => release(tag)), FILES);
    expect(aliases).toEqual({ "1.11": "1.11.1", "1.12": "1.12.0", 1: "1.12.0", latest: "1.12.0" });
  });

  test("tags from before the first dist are left out", () => {
    const { versions, aliases } = buildPackageTable([release("v1.8.0", {}), release("v1.9.0")], FILES);
    expect(Object.keys(versions)).toEqual(["1.9.0"]);
    expect(aliases["1.8"]).toBeUndefined();
  });

  test("a later release without its files stops the build", () => {
    expect(() => buildPackageTable([release("v1.9.0"), release("v1.10.0", {})], FILES)).toThrow("v1.10.0");
    expect(() => buildPackageTable([release("v1.9.0", { "no.js": "a" })], FILES)).toThrow("not all of");
    expect(() => buildPackageTable([release("v1.8.0", {})], FILES)).toThrow("no stable tag");
  });

  test("ignores tags that are not versions", () => {
    for (const tag of ["v1", "v1.2", "1.2.3", "v1.2.3.4", "v01.2.3", "v1.2.3-", "v1.2.3/x", "vnext", "v1.2.3+b"]) {
      expect(parseTag(tag)).toBeNull();
    }
  });
});
