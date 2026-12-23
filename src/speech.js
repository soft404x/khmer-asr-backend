import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join, resolve} from 'node:path';

const project = fileURLToPath(new URL('../', import.meta.url));
export const maxBytes = 16 * 32000;

export function modelPaths() {
  const root = resolve(process.env.MODEL_ROOT || project);
  return [
    ['local-models/sota-v1/model.int8.onnx','33f729bcdb237271e1db429ec1b4fb58d96add6428a1478257d3fb5e5c56c7ec'],
    ['local-models/sota-v1/tokens.txt','2e74d5e2c9d2b88970aea0c62c43b3631f0f3757bc7a9138f3f4faefb32a1283'],
    ['assets/vad/silero_vad.onnx','2623a2953f6ff3d2c1e61740c6cdb7168133479b267dfef114a4a3cc5bdd788f']
  ].map(([file, expected]) => {
    const path = join(root, file);
    if (createHash('sha256').update(readFileSync(path)).digest('hex') !== expected)
      throw Error('Model verification failed');
    return path;
  });
}

// One warm, isolated CPU decoder. Reject excess work instead of building an
// unbounded queue of audio. A failed worker is replaced on the next request.
export function createSpeech() {
  const paths = modelPaths();
  let child, pending, busy = false;
  function fail(worker) {
    if (!worker || child !== worker) return;
    child = undefined;
    worker.kill('SIGKILL');
    pending?.reject(Error('Speech engine unavailable'));
    pending = undefined;
  }
  function reply(worker) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail(worker), 20000);
      pending = {
        resolve(value) { clearTimeout(timer); resolve(value); },
        reject(error) { clearTimeout(timer); reject(error); }
      };
    });
  }
  async function load() {
    if (child) return;
    const worker = spawn(join(project,'.runtime/recognize'), paths, {
      env: {LANG:'en_US.UTF-8'}, stdio: ['pipe','pipe','ignore']
    });
    child = worker;
    const cleanup = () => fail(worker);
    worker.on('error',cleanup).on('exit',cleanup);
    worker.stdin.on('error',cleanup);
    worker.stdout.on('error',cleanup);
    let buffer = Buffer.alloc(0);
    worker.stdout.on('data', chunk => {
      if (worker !== child) return;
      buffer = Buffer.concat([buffer,chunk]);
      if (buffer.length < 4) return;
      const size = buffer.readUInt32LE();
      if (!pending || size > 65536 || buffer.length > size + 4) return cleanup();
      if (buffer.length === size + 4) {
        const message = buffer.toString('utf8',4).trim();
        buffer = Buffer.alloc(0);
        pending.resolve(message);
        pending = undefined;
      }
    });
    await reply(worker);
  }
  return {
    load,
    close() { fail(child); },
    async decode(pcm) {
      if (busy) throw Error('Busy');
      if (!Buffer.isBuffer(pcm) || !pcm.length || pcm.length % 2 || pcm.length > maxBytes)
        throw Error('Invalid PCM');
      busy = true;
      try {
        await load();
        const header = Buffer.alloc(4);
        header.writeUInt32LE(pcm.length / 2);
        const result = reply(child);
        child.stdin.write(header);
        child.stdin.write(pcm);
        return await result;
      } finally { busy = false; }
    }
  };
}
