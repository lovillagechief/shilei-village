const cfg = window.APP_CONFIG;
const supabaseClient = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
const $ = (s) => document.querySelector(s);
const escapeHtml = (s="") => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function statusClass(status){
  if(status==="已完成") return "done";
  if(status==="處理中"||status==="已受理"||status==="已轉交權責單位") return "progress";
  return "pending";
}
function photoPublicUrl(path){
  return supabaseClient.storage.from("report-photos").getPublicUrl(path).data.publicUrl;
}
async function getPublicReports(){
  const {data,error}=await supabaseClient.from("public_reports").select("*").order("created_at",{ascending:false}).limit(300);
  if(error) throw error;
  return data||[];
}
function fmtDate(value){
  if(!value) return "尚未設定";
  return new Date(value).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"});
}
