import http from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import express from 'express';
import {WebSocketServer} from 'ws';
import {liveSession} from './live.js';
import {codeResult, logResult, previewResult, textResult, transcribeResult} from './results.js';
import {maxBytes} from './speech.js';
import {parseCode} from './stock-code.js';

function authorized(req, key) {
  if (req.headers.origin || !/^(localhost|127\.0\.0\.1)(:\d{1,5})?$/i.test(req.headers.host ?? '')) return false;
  if (!key) return true;
  const sent = Buffer.from(req.headers.authorization ?? '');
  const expected = Buffer.from('Bearer ' + key);
  return sent.length === expected.length && timingSafeEqual(sent,expected);
}

// POST raw PCM and answer with the JSON that handle returns for it.
function audioRoute(app,path,handle) {
  app.post(path,express.raw({type:'application/octet-stream',limit:maxBytes,inflate:false}),async (req,res) => {
    const pcm = req.body;
    if (!Buffer.isBuffer(pcm) || !pcm.length || pcm.length % 2)
      return res.status(400).json({error:'expected_mono_pcm16le_16000'});
    try {
      res.json(await handle(pcm));
    } catch {
      res.status(503).json({error:'speech_unavailable'});
    }
  });
}

export function createServer(speech, rules, key, codeSpeech) {
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.use((req,res,next) => {
    res.set('Cache-Control','no-store');
    res.set('X-Content-Type-Options','nosniff');
    if (!authorized(req,key)) return res.status(403).json({error:'forbidden'});
    next();
  });
  app.get('/health', (_req,res) => res.json({service:'khmer-stock-asr'}));
  app.post('/v1/stock-code',express.json({limit:4096, inflate:false}), (req,res) => {
    if (typeof req.body?.text !== 'string' || req.body.text.length > 512)
      return res.status(400).json({error:'expected_text'});
    res.json(parseCode(req.body.text,rules));
  });
  audioRoute(app,'/v1/transcribe',async pcm => logResult('transcribe',transcribeResult(await speech.decode(pcm),rules)));
  // Digits-only mode: the model may only answer with spoken digit words.
  if (codeSpeech) audioRoute(app,'/v1/code',async pcm => logResult('code',codeResult(await codeSpeech.decode(pcm),rules)));
  app.use((_req,res) => res.status(404).json({error:'not_found'}));
  app.use((err,_req,res,_next) => res.status([400,413,415].includes(err.status) ? err.status : 500)
    .json({error:'invalid_request'}));

  const server = http.createServer({requestTimeout:20000,headersTimeout:10000},app);
  server.maxConnections = 32;
  const wss = new WebSocketServer({noServer:true,perMessageDeflate:false,maxPayload:64000});
  const liveModes = new Map([['/v1/live',socket => liveSession(socket,pcm => speech.decode(pcm),
    transcript => logResult('final',textResult(transcript)),previewResult)]]);
  if (codeSpeech) liveModes.set('/v1/code/live',socket => liveSession(socket,pcm => codeSpeech.decode(pcm),
    result => logResult('final',codeResult(result,rules)),result => previewResult(result.text)));
  server.on('upgrade',(req,socket,head) => {
    const mode = liveModes.get(req.url);
    if (!mode || !authorized(req,key) || wss.clients.size >= 4) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req,socket,head,mode);
  });
  return server;
}
