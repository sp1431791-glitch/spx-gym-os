import pg from 'pg'; import fs from 'fs';
const c=new pg.Client({connectionString:fs.readFileSync('/tmp/dburl.txt','utf8').trim(),ssl:{rejectUnauthorized:false}});
await c.connect();
const G='4f0e1b1e-b360-4df8-b723-e8ef40ba6c28';
const r=await c.query(`select p.receipt_no,p.status,p.amount_paise,p.method,m.member_code,m.full_name from payments p left join members m on m.id=p.member_id where p.gym_id=$1 order by p.created_at`,[G]);
for(const x of r.rows) console.log(x.receipt_no,'|',x.status,'|',x.amount_paise,'|',x.method,'|',x.member_code,x.full_name);
const d=await c.query(`select token,role,label from demo_links where gym_id=$1`,[G]);
console.log('demo links', d.rows);
await c.end();
