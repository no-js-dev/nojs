// ═══════════════════════════════════════════════════════════════════════
//  TABLE — versions and aliases computed from a list of git tags
// ═══════════════════════════════════════════════════════════════════════

const NUMBER = "(0|[1-9]\\d*)";
const TAG = new RegExp(`^v${NUMBER}\\.${NUMBER}\\.${NUMBER}(-[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$`);

export function parseTag(tag) {
  const match = TAG.exec(tag);
  if (!match) return null;
  const numbers = [Number(match[1]), Number(match[2]), Number(match[3])];
  return { version: tag.slice(1), numbers, prerelease: match[4] !== undefined };
}

export function compareNumbers(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

// `releases`: [{ tag, files: { [file]: sha256 } }], `files` empty when the tag
// has no dist. Returns { versions: { [version]: files }, aliases: { [alias]: version } }.
export function buildPackageTable(releases, requiredFiles) {
  const stable = [];
  const versions = {};
  const aliases = {};

  for (const { tag, files } of releases) {
    const parsed = parseTag(tag);
    if (!parsed) continue;
    const present = requiredFiles.filter((file) => files[file]);
    if (present.length > 0 && present.length < requiredFiles.length) {
      throw new Error(`${tag}: found ${present.join(", ")} but not all of ${requiredFiles.join(", ")}`);
    }
    const servable = present.length > 0;
    if (servable) versions[parsed.version] = files;
    if (!parsed.prerelease) stable.push({ ...parsed, servable });
  }

  stable.sort((a, b) => compareNumbers(a.numbers, b.numbers));
  const first = stable.findIndex((release) => release.servable);
  if (first === -1) throw new Error("no stable tag has the files to serve");

  // Tags older than the first dist are expected. A later one without it is a
  // broken release: leaving it out would silently keep the aliases behind.
  const broken = stable.slice(first).find((release) => !release.servable);
  if (broken) throw new Error(`v${broken.version}: the tag does not have ${requiredFiles.join(", ")}`);

  for (const { version, numbers: [major, minor] } of stable.slice(first)) {
    aliases[`${major}.${minor}`] = version;
    aliases[`${major}`] = version;
    aliases.latest = version;
  }
  return { versions, aliases };
}
