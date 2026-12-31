import net from 'node:net';

export function isPortFree(port, host) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', (err) => {
      if (err.code === 'EADDRINUSE' || err.code === 'EACCES') {
        resolve(false);
      } else {
        resolve(false);
      }
    });
    tester.once('listening', () => {
      tester.close(() => resolve(true));
    });
    tester.listen(port, host);
  });
}

export async function findAvailablePort(preferredPort, host, { strict = false, maxAttempts = 15 } = {}) {
  for (let offset = 0; offset < maxAttempts; offset += 1) {
    const candidate = preferredPort + offset;
    if (candidate > 65535) break;
    const free = await isPortFree(candidate, host);
    if (free) return candidate;
    if (strict) {
      throw new Error(`Port ${preferredPort} is already in use and STRICT_PORT=true.`);
    }
  }
  throw new Error(`No available port found starting from ${preferredPort}.`);
}
