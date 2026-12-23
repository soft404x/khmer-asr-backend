import {WebSocket} from 'ws';
import {maxBytes} from './speech.js';

// One spoken stock code per connection. At most one decode runs per session.
// New audio is coalesced. finalize and preview turn a decode result into the
// final and partial message bodies.
export function liveSession(socket,decode,finalize,preview) {
  const audio = Buffer.alloc(maxBytes);
  let size = 0, last = 0, busy = false, ending = false, messages = 0;
  const timeout = setTimeout(() => socket.close(1008,'Session expired'),35000);
  const interval = setInterval(() => void pump(),1000);
  function clean() {
    clearTimeout(timeout);
    clearInterval(interval);
    audio.fill(0);
  }
  socket.on('close',clean);
  socket.on('error',() => socket.terminate());
  socket.on('message',(data,binary) => {
    if (++messages > 2000 || ending) return socket.close(1008,'Invalid sequence');
    if (!binary) {
      if (data.toString() !== 'stop' || !size) return socket.close(1008,'Expected audio then stop');
      ending = true;
      void pump();
      return;
    }
    if (!data.length || data.length % 2 || size + data.length > maxBytes)
      return socket.close(1009,'Invalid audio length');
    data.copy(audio,size);
    size += data.length;
    if (size === maxBytes) { ending = true; void pump(); }
  });
  async function pump() {
    if (busy || socket.readyState !== WebSocket.OPEN || (!ending && size-last < 16000)) return;
    const final = ending;
    busy = true;
    last = size;
    try {
      const result = await decode(Buffer.from(audio.subarray(0,size)));
      if (socket.readyState !== WebSocket.OPEN) return;
      if (final) {
        socket.send(JSON.stringify({type:'final',...finalize(result)}));
        socket.close(1000);
      } else if (!ending && socket.bufferedAmount < 65536) {
        socket.send(JSON.stringify({type:'partial',...preview(result)}));
      }
    } catch {
      if (final) socket.close(1013,'Retry');
      else last = 0;
    } finally {
      busy = false;
      if (!final && ending) void pump();
    }
  }
}
