// Local real-Postgres harness: boots an embedded Postgres so the cloud code path can be tested.
import EmbeddedPostgres from 'embedded-postgres';
const dir=process.env.PG_DIR||'/tmp/pgcloud', port=+(process.env.PG_PORT||55432);
const pg=new EmbeddedPostgres({databaseDir:dir,user:'postgres',password:'postgres',port,persistent:true});
await pg.initialise();
await pg.start();
try{ await pg.createDatabase('spx'); }catch(e){ console.log('db exists:',e.message); }
console.log('READY postgres://postgres:postgres@127.0.0.1:'+port+'/spx');
process.exit(0);
