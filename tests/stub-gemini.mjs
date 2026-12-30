// A local stand-in for the Gemini API, so tests exercise the real server route without network or keys.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const fixture = readFileSync(new URL("./stub-output.json", import.meta.url), "utf8");
const reply = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};
const answer = (text) => ({ candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }] });

createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    if (req.method === "GET") return reply(res, 200, { ok: true });
    if (body.includes("STUB_401")) return reply(res, 401, { error: { code: 401, message: "secret auth detail" } });
    if (body.includes("STUB_403")) return reply(res, 403, { error: { code: 403, message: "secret permission detail" } });
    if (body.includes("STUB_404")) return reply(res, 404, { error: { code: 404, message: "secret model detail" } });
    if (body.includes("STUB_429")) return reply(res, 429, { error: { code: 429, message: "secret quota detail" } });
    if (body.includes("STUB_503")) return reply(res, 503, { error: { code: 503, message: "secret overload detail" } });
    if (body.includes("STUB_500")) return reply(res, 500, { error: { code: 500, message: "secret internal detail" } });
    if (body.includes("STUB_BADJSON")) return reply(res, 200, answer("{not json"));
    if (body.includes("STUB_BADSHAPE")) return reply(res, 200, answer('{"projectTitle":"x"}'));
    if (body.includes("STUB_SLOW")) return setTimeout(() => reply(res, 200, answer(fixture)), 6000);
    reply(res, 200, answer(fixture));
  });
}).listen(4010);
