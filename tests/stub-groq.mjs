import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const fixture = readFileSync(new URL("./stub-output.json", import.meta.url), "utf8");
const reply = (res, status, body, headers = {}) => {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
};
const answer = (content) => ({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] });

createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    if (req.method === "GET") return reply(res, 200, { ok: true });
    if (body.includes("STUB_NETWORK")) return req.socket.destroy();
    if (body.includes("STUB_401")) return reply(res, 401, { error: { message: "secret auth detail" } });
    if (body.includes("STUB_403")) return reply(res, 403, { error: { message: "secret permission detail" } });
    if (body.includes("STUB_404")) return reply(res, 404, { error: { message: "secret model detail" } });
    if (body.includes("STUB_429")) return reply(res, 429, { error: { message: "secret quota detail" } }, { "Retry-After": "3" });
    if (body.includes("STUB_500")) return reply(res, 500, { error: { message: "secret internal detail" } });
    if (body.includes("STUB_503")) return reply(res, 503, { error: { message: "secret overload detail" } });
    if (body.includes("STUB_BADJSON")) return reply(res, 200, answer("{not json"));
    if (body.includes("STUB_BADSHAPE")) return reply(res, 200, answer('{"projectTitle":"x"}'));
    if (body.includes("STUB_MALFORMED")) {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end("{not json");
    }
    if (body.includes("STUB_SLOW")) return setTimeout(() => reply(res, 200, answer(fixture)), 6000);
    reply(res, 200, answer(fixture));
  });
}).listen(4011);
