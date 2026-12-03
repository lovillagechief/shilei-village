import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": Deno.env.get("ALLOWED_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await req.json();
    const category = String(body.category ?? "").trim();
    const location = String(body.location ?? "").trim();
    const description = String(body.description ?? "").trim();
    const reporterName = String(body.reporter_name ?? "").trim();
    const reporterPhone = String(body.reporter_phone ?? "").trim();
    const latitude = body.latitude === null || body.latitude === "" ? null : Number(body.latitude);
    const longitude = body.longitude === null || body.longitude === "" ? null : Number(body.longitude);
    const photoPaths = Array.isArray(body.photo_paths) ? body.photo_paths.slice(0, 5) : [];

    if (!category || category.length > 40) return json({ error: "請選擇正確的通報類別。" }, 400);
    if (location.length < 2 || location.length > 200) return json({ error: "請填寫問題地點。" }, 400);
    if (description.length < 5 || description.length > 3000) return json({ error: "問題描述至少 5 個字，最多 3000 字。" }, 400);
    if (!reporterName || reporterName.length > 80) return json({ error: "請填寫通報人姓名。" }, 400);
    if (!/^[0-9+\-\s()]{6,30}$/.test(reporterPhone)) return json({ error: "請填寫有效的聯絡電話。" }, 400);
    if ((latitude === null) !== (longitude === null)) return json({ error: "地圖座標不完整。" }, 400);
    if (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) return json({ error: "緯度不正確。" }, 400);
    if (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) return json({ error: "經度不正確。" }, 400);
    if (photoPaths.some((p: unknown) => typeof p !== "string" || !p.startsWith("incoming/"))) {
      return json({ error: "照片資料格式不正確。" }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "Server configuration missing" }, 500);

    const supabase = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: report, error: reportError } = await supabase
      .from("reports")
      .insert({
        category, location, description,
        reporter_name: reporterName,
        reporter_phone: reporterPhone,
        latitude, longitude,
        status: "待確認",
        is_public: true,
      })
      .select("id, case_number, created_at")
      .single();

    if (reportError || !report) {
      console.error(reportError);
      return json({ error: "案件建立失敗，請稍後再試。" }, 500);
    }

    if (photoPaths.length) {
      const rows = photoPaths.map((path: string) => ({
        report_id: report.id,
        storage_path: path,
        photo_type: "通報",
        is_public: true,
      }));
      const { error: photoError } = await supabase.from("report_photos").insert(rows);
      if (photoError) console.error("photo metadata insert failed", photoError);
    }

    const { error: updateError } = await supabase.from("report_updates").insert({
      report_id: report.id,
      old_status: null,
      new_status: "待確認",
      public_reply: "案件已收到，等待里長確認。",
    });
    if (updateError) console.error("initial update insert failed", updateError);

    return json({
      success: true,
      case_number: report.case_number,
      report_id: report.id,
      created_at: report.created_at,
    }, 201);
  } catch (error) {
    console.error(error);
    return json({ error: "資料格式錯誤，請重新填寫。" }, 400);
  }
});
