// Start Photon, our own address search, on this computer only (http://localhost:2322). Free and open source.
//   npm run photon
// Needs Java 21 or newer (JAVA_BIN names it, otherwise "java") and, in data/photon/, the Photon jar and the unpacked
// US database (photon_data/) from https://download1.graphhopper.com/public/north-america/usa/ .
import { spawn } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(dirname(fileURLToPath(import.meta.url))), 'data', 'photon');
const jar = existsSync(dir) ? readdirSync(dir).filter((f) => /^photon-.*\.jar$/.test(f)).sort().at(-1) : null;
if (!jar || !existsSync(join(dir, 'photon_data'))) {
  console.error(`Photon is not set up in ${dir} (need photon-*.jar and photon_data/)`);
  process.exit(1);
}
// 127.0.0.1: only this computer can reach it. -cors-any: the map page (another port) may ask it.
const child = spawn(process.env.JAVA_BIN ?? 'java', ['-Xmx6g', '-jar', jar, 'serve', '-listen-ip', '127.0.0.1', '-cors-any'],
  { cwd: dir, stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 0));
