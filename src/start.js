import {createServer} from './server.js';
import {createSpeech} from './speech.js';
import {createCodeSpeech} from './code-speech.js';
import {stockRules} from './stock-code.js';

async function start() {
  const port = Number(process.env.PORT || 3210);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid port');
  const key = process.env.ASR_KEY;
  if (key !== undefined && key.length < 32) throw Error('Invalid key');
  const rules = stockRules();
  const speech = createSpeech();
  const codeSpeech = createCodeSpeech();
  const server = createServer(speech,rules,key,codeSpeech);
  const stop = () => {
    speech.close();
    codeSpeech.close();
    server.close();
    process.exit();
  };
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
  server.on('error',() => {
    console.error('Server unavailable. Check PORT and local permissions.');
    speech.close();
    process.exitCode = 1;
  });
  await speech.load();
  await codeSpeech.load();
  server.listen(port,'127.0.0.1',() => console.log('Local Khmer API listening on 127.0.0.1 port',server.address().port));
}
start().catch(() => {
  console.error('Startup failed. Check runtime, model files, stock settings and local configuration.');
  process.exit(1);
});
