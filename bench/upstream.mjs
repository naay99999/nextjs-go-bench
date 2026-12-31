// Stands in for a database or third-party API that takes 100 ms to answer.
import { createServer } from "node:http";

const body = JSON.stringify({ items: Array.from({ length: 20 }, (_, id) => ({ id, name: `item ${id}` })) });
createServer((_, res) => {
  setTimeout(() => res.writeHead(200, { "content-type": "application/json" }).end(body), 100);
}).listen(4100);
