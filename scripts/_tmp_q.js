const {sql}=require('../lib/db');
(async()=>{
const s=await sql().query("SELECT today_stats FROM students WHERE id='00021'");console.log(s);
const r=await sql().query("SELECT category, count(*)::int n, min(ts) a, max(ts) b FROM records WHERE student_id='00021' AND ts >= '2026-12-25T00:00:00+09:00' GROUP BY category ORDER BY n DESC");console.log(r);
})();
