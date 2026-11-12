'use strict';
// Makes the value for OPERATOR_PASSWORD_HASH:  node hash-password.js
// The password is read from the keyboard (it is shown as you type), or from the HASH_THIS environment variable. Nothing is stored anywhere.
const crypto = require('crypto');
const make = pw => {
  if (!pw || pw.length < 12) { console.error('Use a password of at least 12 characters.'); process.exit(1); }
  // Same cost as the app uses for account passwords (N=2^15, r=8, p=3, see SCRYPT_NOW in server.js); the cost is part of the value.
  const N = 2 ** 15, r = 8, p = 3, salt = crypto.randomBytes(16);
  console.log(`scrypt$${N}$${r}$${p}$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64, { N, r, p, maxmem: 64 * 1024 * 1024 }).toString('hex')}`);
};
if (process.env.HASH_THIS) make(process.env.HASH_THIS);
else {
  process.stdout.write('Operator password (at least 12 characters): ');
  require('readline').createInterface({ input: process.stdin }).once('line', line => { make(line.trim()); process.exit(0); });
}
