#!/usr/bin/env node
// Release signing for the Mac player's self-updater.
//   node tools/sign-release.mjs keygen <private-key-file>            → writes the key, prints the PUBLIC key (give it to build-app.sh as UPDATE_PUBLIC_KEY)
//   node tools/sign-release.mjs sign <private-key-file> <zip> <version> <download-url> [notes]
//        → prints the JSON entry; put it under "macos" in <DATA>/agent/releases.json on the server.
import crypto from 'node:crypto';
import fs from 'node:fs';

const [cmd, keyFile, ...rest] = process.argv.slice(2);
const rawPublic = (pub) => Buffer.from(pub.export({ format: 'jwk' }).x, 'base64url').toString('base64');

if (cmd === 'keygen' && keyFile) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(keyFile, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
  console.log('Public key (UPDATE_PUBLIC_KEY):', rawPublic(publicKey));
} else if (cmd === 'sign' && keyFile && rest.length >= 3) {
  const [zip, version, url, notes] = rest;
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
  const key = crypto.createPrivateKey(fs.readFileSync(keyFile));
  const signature = crypto.sign(null, Buffer.from(sha256), key).toString('base64');   // signs the hex digest, as the app verifies it
  console.log(JSON.stringify({ macos: { version, url, sha256, signature, notes: notes ?? '' } }, null, 2));
} else {
  console.error('usage: sign-release.mjs keygen <key> | sign <key> <zip> <version> <url> [notes]'); process.exit(1);
}
