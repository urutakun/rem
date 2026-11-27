import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./fixtures/', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript' };

createServer((request, response) => {
  const file = request.url === '/' ? '/page.html' : request.url ?? '/page.html';
  try {
    const body = readFileSync(join(root, file));
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'text/plain' });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end('Not found');
  }
}).listen(4173);
