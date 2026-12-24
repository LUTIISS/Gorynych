// Stands in for helpers/tunnel. The "public" address is on this very computer, with a certificate made by ourselves, and
// what comes to it is handed over through the door of the service, as the real one does.
import { readFileSync } from "node:fs";
import { connect } from "node:net";
import { createServer } from "node:tls";

const [, , , door] = process.argv;
const { OUTSIDE_KEY, OUTSIDE_CERTIFICATE, OUTSIDE_PORT } = process.env;
const say = (said) => process.stdout.write(`${JSON.stringify(said)}\n`);

say({ step: "starting" });
const seal = { key: readFileSync(OUTSIDE_KEY), cert: readFileSync(OUTSIDE_CERTIFICATE) };
const server = createServer(seal, (outside) => {
  const inside = connect(door);
  outside.pipe(inside).pipe(outside);
  outside.on("error", () => inside.destroy());
  inside.on("error", () => outside.destroy());
});
server.on("tlsClientError", () => {});
server.listen(Number(OUTSIDE_PORT), "127.0.0.1", () => {
  const address = `https://localhost:${OUTSIDE_PORT}`;
  say({ step: "opening", address });
  say({ step: "open", address });
});
process.stdin.resume().on("end", () => process.exit(0));
