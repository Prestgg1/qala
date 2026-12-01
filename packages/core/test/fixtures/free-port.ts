import { createServer } from "node:net";

/**
 * A TCP port the OS reports free right now. Tests must not hard-code ports: anything in the ephemeral range
 * (32768-60999 on Linux) can be taken at any moment by an outgoing connection (a PostgreSQL client, fetch), which
 * made fixed-port tests fail with EADDRINUSE at random.
 */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}
