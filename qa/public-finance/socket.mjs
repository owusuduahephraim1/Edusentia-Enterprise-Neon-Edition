// Local-only adapter for Neon tagged queries. All tenant requests use the Worker role.
import pg from "pg";
export function neon(url){
 const database=new URL(url).pathname.slice(1);
 if(!process.env.PGHOST?.startsWith('/')||!/^edusentia_lifecycle_(basic|shs|master)_[0-9_]+$/.test(database))throw Error("Fixture database required");
 async function execute(items){
  const c=new pg.Client({database,user:"edusentia_runtime",host:process.env.PGHOST});
  await c.connect();
  try{
   await c.query("BEGIN");
   await c.query("SET LOCAL ROLE edusentia_worker_runtime");
   const result=[];
   for(const item of items)result.push((await c.query(item.text,item.values)).rows);
   await c.query("COMMIT");
   return result;
  }catch(e){await c.query("ROLLBACK");throw e}finally{await c.end()}
 }
 const sql=(strings,...values)=>sql.query(strings.reduce((a,b,i)=>a+"$"+i+b),values);
 sql.query=(text,values=[])=>({text,values,then(resolve,reject){execute([this]).then(r=>resolve(r[0]),reject)}});
 sql.transaction=items=>execute(typeof items==="function"?items(sql):items);
 return sql;
}
