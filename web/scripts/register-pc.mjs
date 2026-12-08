import crypto from 'node:crypto';

const pcName = process.argv[2] || 'LAB-PC-01';
const rawToken = crypto.randomBytes(32).toString('hex');
const tokenHash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');

console.log('=== LabGuard PC Registration ===');
console.log(`PC Name:       ${pcName}`);
console.log(`Machine Token: ${rawToken}`);
console.log(`Token Hash:    ${tokenHash}`);
console.log('\n1) Run this SQL in Supabase SQL Editor:');
console.log(
  `insert into public.computers (pc_name, machine_token_hash, status) values ('${pcName.replace(/'/g, "''")}', '${tokenHash}', 'locked');`
);
console.log('\n2) Put Machine Token into C:\\ProgramData\\LabGuard\\config.json on that PC.');
