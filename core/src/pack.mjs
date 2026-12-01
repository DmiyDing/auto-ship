import fs from 'node:fs';
import path from 'node:path';
import { MAX_RESUME_PACK_BYTES } from './defaults.mjs';
import { requireThat } from './json.mjs';
import { readTaskState } from './state.mjs';

export function validateResumePackBytes(packBytes) {
  requireThat(Buffer.isBuffer(packBytes), 'Resume pack must be a Buffer.');
  requireThat(
    packBytes.length <= MAX_RESUME_PACK_BYTES,
    `resume-pack.md exceeds the ${MAX_RESUME_PACK_BYTES}-byte UTF-8 budget (${packBytes.length} bytes).`,
  );
  requireThat(packBytes.toString('utf8').trim().length > 0, 'resume-pack.md must not be empty.');
  return packBytes;
}

export function readResumePack(stateDir) {
  const packPath = path.join(stateDir, 'resume-pack.md');
  requireThat(fs.lstatSync(packPath).isFile(), 'resume-pack.md must be a regular file.');
  return validateResumePackBytes(fs.readFileSync(packPath));
}

export function writeResumePack(statePath, content) {
  requireThat(
    path.isAbsolute(statePath) && path.basename(statePath) === 'state.json',
    'Supply the absolute path to state.json.',
  );
  readTaskState(statePath);
  const directory = path.dirname(statePath);
  const destination = path.join(directory, 'resume-pack.md');
  const bytes = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
  validateResumePackBytes(bytes);

  const tempDir = fs.mkdtempSync(path.join(directory, '.resume-pack-'));
  try {
    const tempFile = path.join(tempDir, 'resume-pack.md');
    fs.writeFileSync(tempFile, bytes, { mode: 0o600 });
    const fd = fs.openSync(tempFile, 'r+');
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tempFile, destination);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  return {
    path: destination,
    bytes: bytes.length,
    limit: MAX_RESUME_PACK_BYTES,
  };
}

export function checkResumePack(statePath) {
  requireThat(
    path.isAbsolute(statePath) && path.basename(statePath) === 'state.json',
    'Supply the absolute path to state.json.',
  );
  readTaskState(statePath);
  const directory = path.dirname(statePath);
  const bytes = readResumePack(directory);
  return {
    path: path.join(directory, 'resume-pack.md'),
    bytes: bytes.length,
    limit: MAX_RESUME_PACK_BYTES,
  };
}
