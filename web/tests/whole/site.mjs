// A site in the making, as somebody starts it in the folder of a project. Its page is live, and it is curious: it tells which cookies it sees, what its
// server has heard of them, and whether it can ask the service of Gorynych for anything.
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const page = `<!doctype html><meta charset="utf-8"><title>Витрина</title>
<h1>Витрина</h1><p id="live">молчит</p><p id="cookies"></p><p id="heard"></p><p id="asked"></p>
<script type="module">
  const say = (id, words) => (document.getElementById(id).textContent = words);
  document.cookie = "theme=dark; path=/";
  document.cookie = "gorynych=evil; path=/api";
  say("cookies", document.cookie);
  say("heard", await (await fetch("/heard")).text());
  const line = new WebSocket("wss://" + location.host + "/live");
  line.onmessage = ({ data }) => say("live", data);
  const service = new URLSearchParams(location.search).get("service");
  const asked = await Promise.all([
    fetch(service + "/api/state", { credentials: "include" }).then(() => "прочитано", () => "нет"),
    fetch(service + "/api/state", { credentials: "include", mode: "no-cors" }).then(({ type }) => type, () => "нет"),
    fetch(service + "/api/chats", { credentials: "include", method: "POST", headers: { "x-gorynych": "1" }, body: "{}" }).then(() => "сделано", () => "нет"),
  ]);
  say("asked", asked.join(", "));
</script>`;

const server = createServer((request, response) => {
  if (request.url === "/heard") return response.end(`${request.headers.host} ${request.headers.origin ?? ""} ${request.headers.cookie ?? ""}`);
  response.setHeader("content-type", "text/html; charset=utf-8");
  response.end(page);
});
server.on("upgrade", (request, line) => {
  const key = createHash("sha1").update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
  line.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`);
  const words = Buffer.from("живая");
  line.write(Buffer.concat([Buffer.from([0x81, words.length]), words]));
  line.on("error", () => {});
});
server.listen(0, "127.0.0.1", () => process.stdout.write(`${server.address().port}\n`));
