import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const appRoot = resolve(import.meta.dirname, '..');
const serverRoot = resolve(appRoot, '.next/standalone/apps/cloud');
const serverNext = resolve(serverRoot, '.next');

if (!existsSync(resolve(serverRoot, 'server.js'))) {
  throw new Error('Standalone server was not generated. Run this script after next build.');
}

mkdirSync(serverNext, { recursive: true });
cpSync(resolve(appRoot, '.next/static'), resolve(serverNext, 'static'), { recursive: true });
if (existsSync(resolve(appRoot, 'public'))) {
  cpSync(resolve(appRoot, 'public'), resolve(serverRoot, 'public'), { recursive: true });
}

// Next's standalone file trace includes the sharp native module but can omit
// its Windows libvips DLLs. Copy the complete platform package so image
// routes and the support widget work from the standalone runtime as they do
// from `next dev` and `next start`.
const standaloneRoot = resolve(appRoot, '.next/standalone');
const sharpPlatform = resolve(appRoot, '../../node_modules/.pnpm/@img+sharp-win32-x64@0.35.5/node_modules/@img/sharp-win32-x64');
if (existsSync(sharpPlatform)) {
  for (const destination of [
    resolve(standaloneRoot, 'node_modules/.pnpm/@img+sharp-win32-x64@0.35.5/node_modules/@img/sharp-win32-x64'),
    resolve(serverRoot, 'node_modules/.pnpm/@img+sharp-win32-x64@0.35.5/node_modules/@img/sharp-win32-x64'),
  ]) {
    cpSync(sharpPlatform, destination, { recursive: true, force: true });
  }
}
