(() => {
  const $id = (id) => document.getElementById(id);
  const STATUS = ['待確認','已受理','處理中','已轉交權責單位','已完成','暫無法處理'];
  let reports = [];
  let activeReport = null;
  let adminName = '';
  let recoveryMode = false;

  function showResetPanel() {
    recoveryMode = true;
    $id('loginPanel').classList.add('hidden');
    $id('dashboard').classList.add('hidden');
    $id('resetPanel').classList.remove('hidden');
    message('resetMessage','請設定新密碼。','notice');
  }

  function message(id, text, type='notice') {
    const el = $id(id); el.className = `${type}`; el.textContent = text; el.classList.remove('hidden');
  }
  function clearMessage(id) { const el=$id(id); el.classList.add('hidden'); el.textContent=''; }
  function statusPill(status) {
    const cls = status === '已完成' ? 'done' : (['已受理','處理中','已轉交權責單位'].includes(status) ? 'progress' : 'pending');
    return `<span class="status-pill ${cls}">${escapeHtml(status || '')}</span>`;
  }
  function localDate(value) {
    if (!value) return '未設定';
    return new Date(value).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
  }
  async function requireAdmin(user) {
    const {data,error}=await supabaseClient.from('admin_users').select('display_name').eq('auth_user_id',user.id).maybeSingle();
    if(error) throw error;
    if(!data) throw new Error('此電子郵件尚未被授權為里長管理者，請聯絡系統管理者。');
    adminName=data.display_name || '里長';
    $id('adminIdentity').textContent=`登入帳號：${user.email}｜${adminName}`;
  }
  async function showSession() {
    if (recoveryMode) return;
    const {data,error}=await supabaseClient.auth.getSession(); if(error) throw error;
    if(!data.session){$id('loginPanel').classList.remove('hidden');$id('dashboard').classList.add('hidden');return;}
    try {
      await requireAdmin(data.session.user);
      $id('loginPanel').classList.add('hidden');$id('dashboard').classList.remove('hidden');
      await loadReports();
    } catch(e) {
      await supabaseClient.auth.signOut();
      $id('loginPanel').classList.remove('hidden');$id('dashboard').classList.add('hidden');
      message('loginMessage',e.message,'notice error');
    }
  }
  async function loadReports() {
    $id('reportRows').innerHTML='<tr><td colspan="6" class="empty-row">載入案件中…</td></tr>';
    const {data,error}=await supabaseClient.from('reports').select('*').order('created_at',{ascending:false}).limit(1000);
    if(error) throw error;
    reports=data||[];
    const cats=[...new Set(reports.map(r=>r.category).filter(Boolean))].sort();
    const catSelect=$id('categoryFilter'); const selected=catSelect.value;
    catSelect.innerHTML='<option value="">全部類別</option>'+cats.map(c=>`<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    catSelect.value=cats.includes(selected)?selected:'';
    renderStats(); renderRows();
  }
  function renderStats() {
    $id('stats').innerHTML=[['全部案件',reports.length],['待確認',reports.filter(r=>r.status==='待確認').length],['處理中',reports.filter(r=>r.status==='處理中'||r.status==='已受理'||r.status==='已轉交權責單位').length],['已完成',reports.filter(r=>r.status==='已完成').length]].map(([label,n])=>`<div class="admin-stat"><b>${n}</b><span>${label}</span></div>`).join('');
  }
  function renderRows() {
    const q=$id('searchInput').value.trim().toLowerCase(), st=$id('statusFilter').value, cat=$id('categoryFilter').value;
    const filtered=reports.filter(r=>{
      const hay=[r.case_number,r.location,r.reporter_name,r.reporter_phone,r.description].join(' ').toLowerCase();
      return (!q||hay.includes(q))&&(!st||r.status===st)&&(!cat||r.category===cat);
    });
    $id('resultCount').textContent=`顯示 ${filtered.length} 筆，共 ${reports.length} 筆案件（最多載入最新 1,000 筆）`;
    $id('reportRows').innerHTML=filtered.length?filtered.map(r=>`<tr>
      <td><b>${escapeHtml(r.case_number)}</b><div class="muted small">${escapeHtml(r.priority||'一般')}</div></td>
      <td>${escapeHtml(r.category)}<div class="muted small">${escapeHtml(r.location)}</div></td>
      <td>${statusPill(r.status)}</td><td>${localDate(r.created_at)}</td>
      <td>${escapeHtml(r.reporter_name)}<div class="muted small">${escapeHtml(r.reporter_phone)}</div></td>
      <td><button class="btn secondary open-case" data-id="${r.id}">管理</button></td></tr>`).join(''):'<tr><td colspan="6" class="empty-row">沒有符合條件的案件</td></tr>';
    document.querySelectorAll('.open-case').forEach(btn=>btn.addEventListener('click',()=>openReport(btn.dataset.id)));
  }
  async function openReport(id) {
    clearMessage('globalMessage');
    const r=reports.find(x=>x.id===id); if(!r)return; activeReport=r;
    $id('detailPanel').classList.remove('hidden');$id('detailTitle').textContent=`案件 ${r.case_number}`;$id('detailMeta').textContent=`建立時間：${localDate(r.created_at)}｜最後更新：${localDate(r.updated_at)}`;
    $id('privateInfo').innerHTML=`<div><b>通報人</b>${escapeHtml(r.reporter_name)}</div><div><b>聯絡電話</b><a href="tel:${escapeHtml(r.reporter_phone)}">${escapeHtml(r.reporter_phone)}</a></div><div><b>案件優先度</b>${escapeHtml(r.priority||'一般')}</div><div><b>是否公開</b>${r.is_public?'公開':'不公開'}</div>`;
    $id('reportDescription').innerHTML=`<p><b>類別：</b>${escapeHtml(r.category)}</p><p>${escapeHtml(r.description).replace(/\n/g,'<br>')}</p>`;
    $id('reportLocation').textContent=r.location||'未提供';
    $id('reportMapLink').innerHTML=(r.latitude!==null&&r.longitude!==null)?`<p><a target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${encodeURIComponent(r.latitude)}&mlon=${encodeURIComponent(r.longitude)}#map=18/${encodeURIComponent(r.latitude)}/${encodeURIComponent(r.longitude)}">在 OpenStreetMap 查看位置</a></p>`:'';
    $id('newStatus').value=r.status;$id('priority').value=r.priority||'一般';$id('agency').value=r.assigned_agency||'';$id('expectedDate').value=r.expected_date||'';
    $id('publicReply').value='';$id('internalNote').value='';$id('progressPhoto').value='';$id('reportId').value=r.id;
    await loadAdminHistory(r.id);
    const {data:photos,error}=await supabaseClient.from('report_photos').select('*').eq('report_id',r.id).order('created_at');
    if(error) throw error;
    $id('reportPhotos').innerHTML=(photos||[]).map(p=>`<a href="${photoPublicUrl(p.storage_path)}" target="_blank" rel="noopener"><img src="${photoPublicUrl(p.storage_path)}" alt="${escapeHtml(p.photo_type)}照片"></a>`).join('')||'<p class="muted">尚無照片</p>';
    $id('detailPanel').scrollIntoView({behavior:'smooth',block:'start'});
  }
  async function loadAdminHistory(id) {
    const {data,error}=await supabaseClient.from('report_updates').select('*').eq('report_id',id).order('created_at',{ascending:false});
    if(error) throw error;
    $id('adminTimeline').innerHTML=(data||[]).length?data.map(u=>`<div class="admin-timeline-item"><b>${escapeHtml(u.new_status)}</b><div class="muted small">${localDate(u.created_at)}</div>${u.public_reply?`<p><b>公開回覆：</b>${escapeHtml(u.public_reply).replace(/\n/g,'<br>')}</p>`:''}${u.internal_note?`<div class="private-note"><b>內部備註（不公開）</b><br>${escapeHtml(u.internal_note).replace(/\n/g,'<br>')}</div>`:''}</div>`).join(''):'<p class="muted">尚無處理紀錄</p>';
  }
  async function saveProgress(event) {
    event.preventDefault(); if(!activeReport)return;
    const btn=$id('saveUpdateBtn');btn.disabled=true;btn.textContent='儲存中…';clearMessage('globalMessage');
    try {
      const photo=$id('progressPhoto').files[0]; let photoPath=null;
      if(photo){
        if(photo.size>5*1024*1024) throw new Error('照片不可超過 5 MB。');
        if(!['image/jpeg','image/png','image/webp'].includes(photo.type)) throw new Error('照片格式只支援 JPG、PNG、WebP。');
        const ext=photo.type==='image/jpeg'?'jpg':photo.type.split('/')[1];
        photoPath=`admin/${activeReport.id}/${crypto.randomUUID()}.${ext}`;
        const {error:upErr}=await supabaseClient.storage.from('report-photos').upload(photoPath,photo,{contentType:photo.type,upsert:false});
        if(upErr) throw upErr;
      }
      const args={
        p_report_id:activeReport.id,
        p_new_status:$id('newStatus').value,
        p_priority:$id('priority').value,
        p_assigned_agency:$id('agency').value.trim()||null,
        p_expected_date:$id('expectedDate').value||null,
        p_public_reply:$id('publicReply').value.trim(),
        p_internal_note:$id('internalNote').value.trim(),
        p_photo_path:photoPath,
        p_photo_type:$id('newStatus').value==='已完成'?'完工':'處理'
      };
      const {error}=await supabaseClient.rpc('admin_update_report',args);
      if(error) throw error;
      message('globalMessage','案件進度已儲存，公開回覆將顯示在民眾案件查詢頁。','notice success');
      await loadReports(); await openReport(activeReport.id);
    } catch(e) { message('globalMessage',`儲存失敗：${e.message}`,'notice error'); }
    finally {btn.disabled=false;btn.textContent='儲存案件進度';}
  }
  $id('forgotPasswordBtn').addEventListener('click',async()=>{
    clearMessage('loginMessage');
    const email=$id('email').value.trim();
    if(!email){message('loginMessage','請先在電子郵件欄位輸入管理員 Email。','notice error');$id('email').focus();return;}
    const btn=$id('forgotPasswordBtn');btn.disabled=true;btn.textContent='寄送中…';
    try{
      const redirectTo=`${location.origin}${location.pathname}`;
      const {error}=await supabaseClient.auth.resetPasswordForEmail(email,{redirectTo});
      if(error)throw error;
      message('loginMessage','如果此 Email 已註冊，系統將寄送密碼重設連結。請檢查收件匣及垃圾郵件匣。','notice success');
    }catch(err){message('loginMessage',`無法寄送重設信：${err.message}`,'notice error');}
    finally{btn.disabled=false;btn.textContent='忘記密碼？寄送重設連結';}
  });

  $id('resetForm').addEventListener('submit',async e=>{
    e.preventDefault();clearMessage('resetMessage');
    const password=$id('newPassword').value,confirm=$id('confirmPassword').value;
    if(password.length<10){message('resetMessage','新密碼至少需要 10 個字元。','notice error');return;}
    if(password!==confirm){message('resetMessage','兩次輸入的密碼不一致。','notice error');return;}
    const btn=$id('resetPasswordBtn');btn.disabled=true;btn.textContent='更新中…';
    try{
      const {data:sessionData,error:sessionError}=await supabaseClient.auth.getSession();
      if(sessionError)throw sessionError;
      if(!sessionData.session)throw new Error('重設連結可能已過期或已使用，請重新申請密碼重設信。');
      const {error}=await supabaseClient.auth.updateUser({password});
      if(error)throw error;
      await supabaseClient.auth.signOut();
      recoveryMode=false;
      $id('resetPanel').classList.add('hidden');
      $id('loginPanel').classList.remove('hidden');
      $id('password').value='';
      message('loginMessage','密碼已更新，請使用新密碼重新登入。','notice success');
    }catch(err){message('resetMessage',`更新失敗：${err.message}`,'notice error');}
    finally{btn.disabled=false;btn.textContent='更新密碼';}
  });

  supabaseClient.auth.onAuthStateChange((event)=>{
    if(event==='PASSWORD_RECOVERY') showResetPanel();
  });

  $id('loginForm').addEventListener('submit',async e=>{
    e.preventDefault();clearMessage('loginMessage');const btn=$id('loginBtn');btn.disabled=true;btn.textContent='登入中…';
    try {const {error}=await supabaseClient.auth.signInWithPassword({email:$id('email').value.trim(),password:$id('password').value});if(error)throw error;await showSession();}
    catch(err){message('loginMessage',err.message,'notice error');}
    finally{btn.disabled=false;btn.textContent='登入管理後台';}
  });
  $id('logoutBtn').addEventListener('click',async()=>{await supabaseClient.auth.signOut();$id('detailPanel').classList.add('hidden');await showSession();});
  $id('refreshBtn').addEventListener('click',()=>loadReports().catch(e=>message('globalMessage',e.message,'notice error')));
  ['searchInput','statusFilter','categoryFilter'].forEach(id=>$id(id).addEventListener(id==='searchInput'?'input':'change',renderRows));
  $id('updateForm').addEventListener('submit',saveProgress);
  $id('closeDetailBtn').addEventListener('click',()=>$id('detailPanel').classList.add('hidden'));
  showSession().catch(e=>message('loginMessage',e.message,'notice error'));
})();
