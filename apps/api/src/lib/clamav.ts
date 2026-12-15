import { connect } from 'node:net';
/** Streams a file to a ClamAV daemon with the INSTREAM command. Returns 'clean', or the signature name when malware is found. */
export function clamScan(host: string, port: number, body: NodeJS.ReadableStream): Promise<{ clean: boolean; result: string }> {
  return new Promise((resolve, reject) => {
    const sock = connect(port, host);
    let reply = '';
    sock.setTimeout(120000, () => { sock.destroy(); reject(new Error('scanner timeout')); });
    sock.on('error', reject);
    sock.on('data', d => { reply += d.toString(); });
    sock.on('end', () => {
      const r = reply.replace(/\0/g, '').trim();
      if (/: OK$/.test(r)) resolve({ clean: true, result: 'OK' });
      else if (/FOUND$/.test(r)) resolve({ clean: false, result: r.replace(/^stream: /, '') });
      else reject(new Error('scanner error: ' + r));
    });
    sock.write('zINSTREAM\0');
    body.on('data', (chunk: Buffer) => {
      const len = Buffer.alloc(4); len.writeUInt32BE(chunk.length);
      sock.write(Buffer.concat([len, chunk]));
    });
    body.on('end', () => sock.write(Buffer.alloc(4)));
    body.on('error', e => { sock.destroy(); reject(e); });
  });
}
