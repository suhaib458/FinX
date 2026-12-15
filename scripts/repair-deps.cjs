const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
function latestInMajor(name, major) {
  const raw = execFileSync('npm', ['view', name + '@' + major, 'version', '--json'], { encoding: 'utf8' });
  const versions = JSON.parse(raw);
  return Array.isArray(versions) ? versions.at(-1) : versions;
}
pkg.overrides = { ...pkg.overrides,
  '@grpc/grpc-js': latestInMajor('@grpc/grpc-js', 1),
  'qs': latestInMajor('qs', 6)
};
fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');
