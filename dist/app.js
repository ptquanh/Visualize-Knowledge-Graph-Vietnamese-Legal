(() => {
  'use strict';
  const STORAGE_KEY = 'legal-kg-mvp-dataset-v1';
  const VIEW_ROOT = 'view:central', VIEW_TIME = 'view:time';
  const MAX_DISPLAY_NODES = 150;
  const $ = id => document.getElementById(id);
  const arrays = ['documents','provisions','versions','relations','effects','sources','evidence','assertions'];
  const colors = {scope:'#9a5967',time:'#7957ac',document:'#4f79ad',article:'#278e84',clause:'#7d9e49',point:'#bf913c',version:'#9c85bf'};
  const radii = {scope:12,time:9,document:10,article:6.5,clause:6,point:5.5,version:4.5};
  const kindLabels = {scope:'Phạm vi tra cứu',time:'Ngày tra cứu',document:'Văn bản',article:'Điều',clause:'Khoản',point:'Điểm',version:'Phiên bản'};
  const state = {layout:'graph',date:'2025-07-01',selectedId:null,versionId:null,relationId:null,panel:null,query:'',imported:false,showComponents:true,showVersions:false,showAmendments:true,showRepeals:true,showConsolidations:true};
  let data, original, maps, graph, forceGraph, treeGraph, toastTimer, messageTimer, currentModel;
  const text = (value,fallback='') => value == null ? fallback : String(value);
  const dateValid = value => typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
  const dateLabel = value => !value ? 'Chưa xác định' : text(value).slice(0,10).split('-').reverse().join('/');
  const normalized = value => text(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase();
  function node(tag,className,content) {
    const element=document.createElement(tag);
    if(className)element.className=className;
    if(content!=null)element.textContent=content;
    return element;
  }
  function safeUrl(value) {
    if(!value || typeof value!=='string')return null;
    try {const url=new URL(value,location.href);return ['http:','https:'].includes(url.protocol)?url.href:null;} catch {return null;}
  }
  function link(label,url) {
    const element=node('a','',label),safe=safeUrl(url);
    if(safe){element.href=safe;element.target='_blank';element.rel='noopener noreferrer';}
    else element.setAttribute('aria-disabled','true');
    return element;
  }
  function button(label,action,className='text-action') {
    const element=node('button',className,label);
    element.type='button';element.addEventListener('click',action);return element;
  }
  function showMessage(message,isError=false) {
    clearTimeout(messageTimer);
    $('app-message').textContent=message;
    $('app-message').classList.toggle('error',isError);
    $('app-message').setAttribute('role',isError?'alert':'status');
    $('app-message').hidden=!message;
    if(message&&!isError)messageTimer=setTimeout(()=>{$('app-message').hidden=true;},6500);
  }
  function toast(message) {
    clearTimeout(toastTimer);$('toast').textContent=message;$('toast').hidden=false;
    toastTimer=setTimeout(()=>{$('toast').hidden=true;},3800);
  }

  function validate(candidate) {
    if(!candidate || typeof candidate!=='object' || Array.isArray(candidate)) throw new Error('Tệp phải chứa một đối tượng dữ liệu JSON.');
    if(candidate.schemaVersion!=='1.0') throw new Error('Phiên bản dữ liệu cần là schemaVersion: "1.0".');
    if(!candidate.dataset || typeof candidate.dataset!=='object') throw new Error('Thiếu thông tin dataset.');
    if(!Array.isArray(candidate.documents) || !candidate.documents.length) throw new Error('Bộ dữ liệu cần có ít nhất một văn bản.');
    const clean=JSON.parse(JSON.stringify(candidate));
    arrays.forEach(name=>{if(clean[name]==null)clean[name]=[];if(!Array.isArray(clean[name]))throw new Error(name+' phải là danh sách.');if(clean[name].length>20000)throw new Error('Danh sách '+name+' quá lớn cho MVP.');});
    const ids=new Set(), byType={};
    arrays.forEach(name=>{byType[name]=new Set();clean[name].forEach(item=>{if(!item || typeof item!=='object' || Array.isArray(item) || typeof item.id!=='string' || !item.id.trim() || item.id.length>250)throw new Error('Mỗi bản ghi trong '+name+' cần ID hợp lệ.');if(ids.has(item.id))throw new Error('ID bị trùng: '+item.id);ids.add(item.id);byType[name].add(item.id);});});
    const check=(id,type,context)=>{if(id!=null && id!=='' && !byType[type].has(id))throw new Error(context+' tham chiếu ID không tồn tại: '+id);};
    const checkDate=(value,context)=>{if(value!=null&&value!==''&&!dateValid(value))throw new Error('Mốc ngày không hợp lệ: '+context);};
    clean.documents.forEach(d=>['issuedDate','effectiveDate','authenticatedDate'].forEach(key=>checkDate(d[key],d.id+' · '+key)));
    if(clean.dataset.defaultAsOf)checkDate(clean.dataset.defaultAsOf,'dataset.defaultAsOf');
    clean.provisions.forEach(p=>{check(p.documentId,'documents','Thành phần');if(!p.documentId)throw new Error('Thành phần cần documentId.');check(p.parentId,'provisions','Thành phần cha');});
    const provisions=new Map(clean.provisions.map(p=>[p.id,p]));
    clean.provisions.forEach(p=>{const visited=new Set([p.id]);let parent=provisions.get(p.parentId);while(parent){if(visited.has(parent.id))throw new Error('Cấu trúc thành phần có vòng lặp.');if(parent.documentId!==p.documentId)throw new Error('Thành phần cha phải thuộc cùng văn bản.');visited.add(parent.id);parent=provisions.get(parent.parentId);}});
    clean.versions.forEach(v=>{check(v.provisionId,'provisions','Phiên bản');if(!v.provisionId)throw new Error('Phiên bản cần provisionId.');['validFrom','validTo'].forEach(k=>{if(v[k]!=null && v[k]!=='' && !dateValid(v[k]))throw new Error('Mốc ngày không hợp lệ trong '+v.id);});if(v.validFrom && v.validTo && v.validFrom>=v.validTo)throw new Error('Khoảng phiên bản cần có ngày bắt đầu trước ngày kết thúc.');if(v.contentKind && !['official_excerpt','normalized_summary'].includes(v.contentKind))throw new Error('contentKind chưa được hỗ trợ: '+v.contentKind);});
    clean.relations.forEach(r=>{if(!ids.has(r.from)||!ids.has(r.to))throw new Error('Quan hệ '+r.id+' tham chiếu nút không tồn tại.');checkDate(r.effectiveDate,r.id+' · effectiveDate');checkDate(r.authenticatedDate,r.id+' · authenticatedDate');});
    clean.effects.forEach(e=>{check(e.sourceDocumentId,'documents','Tác động');check(e.targetDocumentId,'documents','Tác động');check(e.sourceProvisionId,'provisions','Tác động');check(e.targetProvisionId,'provisions','Tác động');checkDate(e.effectiveDate,e.id+' · effectiveDate');});
    clean.evidence.forEach(e=>{if(!e.sourceId)throw new Error('Bằng chứng '+e.id+' cần sourceId.');check(e.sourceId,'sources','Bằng chứng');});
    clean.assertions.forEach(a=>{if(!a.subjectId||!ids.has(a.subjectId))throw new Error('Khẳng định '+a.id+' có chủ thể không tồn tại.');if(a.objectId!=null&&a.objectId!==''&&!ids.has(a.objectId))throw new Error('Khẳng định '+a.id+' có đối tượng không tồn tại.');});
    clean.sources.forEach(source=>{check(source.documentId,'documents','Nguồn văn bản');if(source.url && !safeUrl(source.url))throw new Error('URL nguồn chỉ hỗ trợ HTTP hoặc HTTPS.');if(source.localUrl && !safeUrl(source.localUrl))throw new Error('Đường dẫn bản nguồn không hợp lệ.');});
    arrays.forEach(name=>clean[name].forEach(item=>{['sourceIds','evidenceIds'].forEach(key=>{if(item[key]!=null&&!Array.isArray(item[key]))throw new Error(key+' phải là danh sách ID.');});(item.sourceIds||[]).forEach(id=>check(id,'sources','Nguồn'));(item.evidenceIds||[]).forEach(id=>check(id,'evidence','Bằng chứng'));}));
    return clean;
  }


  function rebuildMaps() {
    maps={};arrays.forEach(name=>maps[name]=new Map(data[name].map(item=>[item.id,item])));
    maps.all=new Map(arrays.flatMap(name=>data[name].map(item=>[item.id,{...item,entityType:name}])));
  }
  function sourcesFor(item) {
    if(!item)return [];
    let result=(item.sourceIds||[]).map(id=>maps.sources.get(id)).filter(Boolean);
    if(!result.length&&maps.documents.has(item.id))result=data.sources.filter(source=>source.documentId===item.id);
    return result;
  }
  function primarySource(item) {
    const sources=sourcesFor(item);
    return sources.find(source=>source.localUrl)||sources.find(source=>/pdf/i.test(source.format||source.url||''))||sources[0]||null;
  }
  function pdfUrl(source,page) {
    if(!source)return null;
    const value=source.localUrl||(/pdf/i.test(source.format||source.url||'')?source.url:null);
    const safe=safeUrl(value);
    return safe&&Number.isInteger(Number(page))&&Number(page)>0?safe.replace(/#.*$/,'')+'#page='+Number(page):safe;
  }
  function provisionsFor(docId) {
    return data.provisions.filter(p=>p.documentId===docId).sort((a,b)=>(Number(a.order)||0)-(Number(b.order)||0)||text(a.label).localeCompare(text(b.label),'vi',{numeric:true}));
  }
  function versionsFor(provisionId) {
    return data.versions.filter(v=>v.provisionId===provisionId).sort((a,b)=>text(a.validFrom).localeCompare(text(b.validFrom)));
  }
  function versionAt(provisionId,date=state.date) {
    return versionsFor(provisionId).filter(v=>v.validFrom&&v.validFrom<=date&&(!v.validTo||date<v.validTo)).at(-1)||null;
  }
  function documentOf(id) {
    if(maps.documents.has(id))return maps.documents.get(id);
    const provision=maps.provisions.get(id);if(provision)return maps.documents.get(provision.documentId);
    const version=maps.versions.get(id);if(version)return documentOf(version.provisionId);
    return null;
  }
  function entityLabel(id) {
    if(id===VIEW_ROOT)return 'Trung ương';
    if(id===VIEW_TIME)return 'Tại '+dateLabel(state.date);
    const entity=maps.all.get(id);if(!entity)return text(id);
    if(entity.entityType==='versions')return (maps.provisions.get(entity.provisionId)?.label||'Phiên bản')+' · từ '+dateLabel(entity.validFrom);
    return entity.number||entity.label||entity.title||id;
  }
  function isConsolidated(doc) {
    return !!doc.authenticatedDate||/hop nhat|vbhn/.test(normalized(text(doc.type)+' '+text(doc.number)));
  }
  function repealAt(provisionId,date=state.date) {
    return data.effects.filter(effect=>effect.targetProvisionId===provisionId&&effect.type==='REPEALS'&&effect.effectiveDate&&effect.effectiveDate<=date).sort((a,b)=>b.effectiveDate.localeCompare(a.effectiveDate))[0]||null;
  }
  function statusFor(doc,date=state.date) {
    if(isConsolidated(doc))return doc.authenticatedDate&&date<doc.authenticatedDate?{label:'Chưa đến ngày xác thực',kind:'future'}:{label:'Bản hợp nhất',kind:'authentication'};
    if(!doc.effectiveDate)return {label:'Chưa đối chiếu đầy đủ',kind:'unknown'};
    if(date<doc.effectiveDate)return {label:'Chưa đến mốc hiệu lực',kind:'future'};
    const effects=data.effects.filter(effect=>effect.targetDocumentId===doc.id&&effect.effectiveDate&&effect.effectiveDate<=date);
    if(effects.some(effect=>effect.type==='REPEALS'&&!effect.targetProvisionId))return {label:'Hết hiệu lực theo căn cứ đã nạp',kind:'repealed'};
    if(effects.length)return {label:'Có thay đổi đã ghi nhận',kind:'changed'};
    return {label:'Đã đến mốc hiệu lực',kind:'active'};
  }
  function provisionStatus(provision,date=state.date) {
    const repeal=repealAt(provision.id,date);
    if(repeal)return {label:'Đã bãi bỏ từ '+dateLabel(repeal.effectiveDate),kind:'repealed'};
    const version=versionAt(provision.id,date),versions=versionsFor(provision.id);
    if(versions.length&&versions.every(v=>v.validFrom&&date<v.validFrom))return {label:'Chưa đến mốc của nội dung',kind:'future'};
    if(version){
      const amended=data.effects.some(effect=>effect.type==='AMENDS'&&effect.targetProvisionId===provision.id&&effect.effectiveDate&&effect.effectiveDate<=date);
      return {label:amended?'Nội dung đã sửa đổi':'Có phiên bản tại ngày tra cứu',kind:amended?'changed':'active'};
    }
    const doc=documentOf(provision.id);
    if(doc&&statusFor(doc,date).kind==='future')return statusFor(doc,date);
    return {label:'Chưa xác định đầy đủ phiên bản',kind:'unknown'};
  }
  function versionStatus(version,date=state.date) {
    if(version.validFrom&&date<version.validFrom)return 'future';
    if(version.validTo&&date>=version.validTo)return 'repealed';
    return versionAt(version.provisionId,date)?.id===version.id?'active':'unknown';
  }

  // The two view nodes and their links are deliberately absent from data and JSON exports.
  function graphModel() {
    const nodes=[
      {id:VIEW_ROOT,label:'Trung ương',kind:'scope',group:'scope',color:colors.scope,radius:radii.scope,status:'active'},
      {id:VIEW_TIME,label:'Tại '+dateLabel(state.date),kind:'time',group:'scope',color:colors.time,radius:radii.time,status:'active'}
    ];
    data.documents.forEach(doc=>nodes.push({id:doc.id,label:doc.number||doc.title,subtitle:doc.title,kind:'document',group:doc.id,color:colors.document,radius:radii.document,status:statusFor(doc).kind}));
    if(state.showComponents||state.showVersions)data.provisions.forEach(provision=>{
      const kind=['article','clause','point'].includes(provision.kind)?provision.kind:'article';
      nodes.push({id:provision.id,label:provision.label||provision.title,kind,group:provision.documentId,color:colors[kind],radius:radii[kind],status:provisionStatus(provision).kind});
    });
    if(state.showVersions)data.versions.forEach(version=>nodes.push({id:version.id,label:'Từ '+dateLabel(version.validFrom),subtitle:maps.provisions.get(version.provisionId)?.label,kind:'version',group:documentOf(version.id)?.id,color:colors.version,radius:radii.version,status:versionStatus(version)}));
    const totalNodes=nodes.length;
    let visibleNodes=nodes.slice(0,MAX_DISPLAY_NODES);
    if(state.selectedId&&!visibleNodes.some(n=>n.id===state.selectedId)){
      const selected=nodes.find(n=>n.id===state.selectedId);
      if(selected)visibleNodes=[...visibleNodes.slice(0,MAX_DISPLAY_NODES-1),selected];
    }
    const ids=new Set(visibleNodes.map(n=>n.id));
    const edges=[{id:'view:scope-time',from:VIEW_ROOT,to:VIEW_TIME,type:'VIEW_CONTEXT',label:'NGÀY TRA CỨU',color:'#c9b7cb',dashed:true,active:true}];
    data.documents.filter(doc=>ids.has(doc.id)).forEach(doc=>edges.push({id:'view:time-'+doc.id,from:VIEW_TIME,to:doc.id,type:'VIEW_CONTEXT',label:isConsolidated(doc)?'BẢN HỢP NHẤT':'VĂN BẢN',color:'#c9c2d0',dashed:true,active:statusFor(doc).kind!=='future'}));
    data.relations.forEach(relation=>{
      if(!ids.has(relation.from)||!ids.has(relation.to))return;
      if(relation.type==='HAS_VERSION'&&!state.showVersions)return;
      if(relation.type==='AMENDS'&&!state.showAmendments)return;
      if(relation.type==='REPEALS'&&!state.showRepeals)return;
      if(['CONSOLIDATES','INCORPORATES_AMENDMENT_FROM'].includes(relation.type)&&!state.showConsolidations)return;
      const consolidated=['CONSOLIDATES','INCORPORATES_AMENDMENT_FROM'].includes(relation.type);
      const boundary=consolidated?(relation.authenticatedDate||documentOf(relation.from)?.authenticatedDate):relation.effectiveDate;
      const active=!boundary||boundary<=state.date;
      const labels={HAS_PART:'CÓ THÀNH PHẦN',HAS_VERSION:'CÓ PHIÊN BẢN',AMENDS:'SỬA ĐỔI',REPEALS:'BÃI BỎ',CONSOLIDATES:'HỢP NHẤT',INCORPORATES_AMENDMENT_FROM:'GHI NHẬN SỬA ĐỔI'};
      edges.push({...relation,label:labels[relation.type]||relation.label||relation.type,active,dashed:!active});
    });
    return {nodes:visibleNodes,edges,selectedId:state.selectedId,totalNodes,truncated:totalNodes>visibleNodes.length};
  }
  function renderGraph() {
    if(!data||!graph)return;
    currentModel=graphModel();
    graph.setData(currentModel);
    $('graph-counter').textContent=state.layout==='tree'?'Cấu trúc phân cấp · '+currentModel.nodes.length+' nút trong bộ lọc':currentModel.nodes.length+' nút · '+currentModel.edges.length+' liên kết';
    $('dataset-counter').textContent=data.documents.length+' văn bản · '+data.provisions.length+' thành phần';
    $('date-display').textContent='Tại '+dateLabel(state.date);
    $('versions-legend').hidden=!state.showVersions;
    $('graph-hint').hidden=!!state.panel;
    $('graph-empty').hidden=true;
    if(currentModel.truncated)showMessage('Đang vẽ '+MAX_DISPLAY_NODES+' / '+currentModel.totalNodes+' nút. Tìm kiếm để mở nút khác; tệp xuất vẫn giữ toàn bộ dữ liệu.');
  }
  function updateLayoutControls() {
    const isTree=state.layout==='tree';
    $('graph-canvas').hidden=isTree;
    $('tree-canvas').hidden=!isTree;
    $('layout-toggle').setAttribute('aria-pressed',String(isTree));
    $('layout-toggle').setAttribute('aria-label',isTree?'Chuyển sang dạng graph':'Chuyển sang dạng cây phân cấp');
    $('layout-toggle').classList.toggle('is-active',isTree);
    $('layout-toggle-label').textContent=isTree?'Dạng graph':'Dạng cây';
    $('graph-legend').hidden=isTree;
    $('tree-note').hidden=!isTree;
    $('tree-expand-all').hidden=!isTree;
    $('tree-collapse-all').hidden=!isTree;
    $('relation-menu').hidden=isTree;
    $('relation-menu').open=false;
    const hint=$('graph-hint');
    hint.querySelector('strong').textContent=isTree?'Cây văn bản pháp luật':'Khám phá từ Trung ương';
    hint.querySelector('span').textContent=isTree?'Bấm thẻ để xem chi tiết. Dùng + / − trên thẻ để mở hoặc thu nhánh.':'Chọn một nút để xem nội dung và căn cứ. Kéo nút để sắp xếp.';
    $('canvas-help').textContent=isTree?'Mở nhánh bằng + · Cuộn để phóng to · Kéo nền để di chuyển':'Cuộn để phóng to · Kéo nền để di chuyển';
    document.querySelector('.skip-link').href=isTree?'#tree-canvas':'#graph-canvas';
    document.title=isTree?'Pháp luật Graph · Cây phân cấp':'Pháp luật Graph · Khám phá quan hệ';
  }
  function setLayout(layout) {
    if(!['graph','tree'].includes(layout)||layout===state.layout)return;
    if(layout==='tree'&&!window.LegalTreeGraph){showMessage('Chưa nạp được chế độ cây. Hãy tải lại trang.',true);return;}
    state.layout=layout;
    updateLayoutControls();
    if(layout==='tree'){
      if(!treeGraph)treeGraph=window.LegalTreeGraph.create({container:$('tree-canvas'),onSelect:id=>selectNode(id)});
      graph=treeGraph;
    } else graph=forceGraph;
    renderGraph();renderInspector();
    requestAnimationFrame(()=>{
      graph.fit();
      if(state.selectedId)graph.focus(state.selectedId);
    });
  }
  function closeInspector() {
    state.panel=null;state.selectedId=null;state.versionId=null;state.relationId=null;
    $('inspector').hidden=true;$('graph-hint').hidden=false;
    if(graph)graph.select(null);
  }
  function selectNode(id,focus=false) {
    if(!id){closeInspector();return;}
    if(![VIEW_ROOT,VIEW_TIME].includes(id)&&!maps.all.has(id))return;
    state.selectedId=id;state.versionId=maps.versions.has(id)?id:null;state.relationId=null;state.panel='node';
    if(maps.provisions.has(id)&&!state.showComponents){state.showComponents=true;$('show-components').checked=true;renderGraph();}
    if(maps.versions.has(id)&&!state.showVersions){state.showVersions=true;$('show-versions').checked=true;renderGraph();}
    if(currentModel?.truncated&&!currentModel.nodes.some(item=>item.id===id))renderGraph();
    graph.select(id);renderInspector();
    if(focus)requestAnimationFrame(()=>graph.focus(id));
  }
  function setDate(value) {
    if(!dateValid(value)||value<'1900-01-01'||value>'2100-12-31'){
      showMessage('Chọn ngày hợp lệ trong khoảng 01/01/1900–31/12/2100.',true);return;
    }
    state.date=value;state.versionId=maps.versions.has(state.selectedId)?state.selectedId:null;
    $('as-of-date').value=value;showMessage('');renderGraph();renderInspector();
  }
  function kindLine(kind,label) {
    const row=node('div','node-kind'),dot=node('i');
    dot.style.setProperty('--node-color',colors[kind]||colors.article);
    row.append(dot,node('span','',label||kindLabels[kind]||'Thành phần'));return row;
  }
  function appendStatus(box,status,detail='Theo dữ liệu đã nạp · Tại '+dateLabel(state.date)) {
    box.append(node('span','status-badge '+status.kind,status.label),node('p','status-detail',detail));
  }
  function appendFacts(box,entries) {
    const dl=node('dl','facts');
    entries.filter(([,value])=>value).forEach(([label,value])=>dl.append(node('dt','',label),node('dd','',value)));
    if(dl.children.length)box.append(dl);
  }
  function appendSourceLinks(box,item,page) {
    const source=primarySource(item)||primarySource(documentOf(item?.id));
    if(!source)return;
    const links=node('div','source-links');
    if(source.url)links.append(link('Nguồn chính thức ↗',source.url));
    const pdf=pdfUrl(source,page||item.pdfPage);
    if(pdf)links.append(link((source.localUrl?'PDF đã lưu':'PDF gốc')+(page||item.pdfPage?' · tr. '+(page||item.pdfPage):'')+' ↗',pdf));
    box.append(links);
  }
  function appendEvidence(box,ids,title='Căn cứ nguồn') {
    const evidence=[...new Set(ids||[])].map(id=>maps.evidence.get(id)).filter(Boolean);
    if(!evidence.length)return;
    box.append(node('h2','',title));
    evidence.forEach(item=>{
      const entry=node('div','evidence-entry'),source=maps.sources.get(item.sourceId);
      entry.append(node('div','evidence-locator',item.locator||source?.title||'Căn cứ đã nạp'));
      if(item.quote)entry.append(node('blockquote','',item.quote));
      if(item.summary)entry.append(node('p','',item.summary));
      const links=node('div','source-links');
      if(source?.url)links.append(link('Xem nguồn ↗',source.url));
      if(source?.localUrl)links.append(link('PDF'+(item.pdfPage?' · tr. '+item.pdfPage:'')+' ↗',pdfUrl(source,item.pdfPage)));
      if(links.children.length)entry.append(links);
      if(item.verifiedAt)entry.append(node('div','source-meta','Đối chiếu: '+dateLabel(item.verifiedAt)));
      box.append(entry);
    });
  }
  function relatedRelations(id) {
    const ids=new Set([id]);
    if(maps.documents.has(id))provisionsFor(id).forEach(p=>ids.add(p.id));
    const version=maps.versions.get(id);if(version)ids.add(version.provisionId);
    return data.relations.filter(r=>!['HAS_PART','HAS_VERSION'].includes(r.type)&&(ids.has(r.from)||ids.has(r.to)));
  }
  function appendRelations(box,id) {
    const relations=relatedRelations(id);
    if(!relations.length)return;
    box.append(node('h2','','Quan hệ pháp lý · '+relations.length));
    relations.forEach(relation=>{
      const item=button('',()=>{state.relationId=state.relationId===relation.id?null:relation.id;renderInspector();},'relation-item'+(state.relationId===relation.id?' is-selected':''));
      item.setAttribute('aria-expanded',String(state.relationId===relation.id));
      item.append(node('span','relation-kind',relation.label||relation.type),node('span','relation-target',entityLabel(relation.from)+' → '+entityLabel(relation.to)));
      const boundary=relation.authenticatedDate||relation.effectiveDate;
      if(boundary)item.append(node('span','relation-date',(state.date<boundary?'Chưa đến mốc · ':relation.authenticatedDate?'Xác thực · ':'Mốc tác động · ')+dateLabel(boundary)));
      box.append(item);
      if(state.relationId===relation.id){
        if(relation.note)box.append(node('p','small-note',relation.note));
        const jumps=node('div','source-links');
        jumps.append(button('Mở nút nguồn',()=>selectNode(relation.from,true)),button('Mở nút đích',()=>selectNode(relation.to,true)));
        box.append(jumps);
        appendEvidence(box,relation.evidenceIds,'Căn cứ quan hệ');
      }
    });
  }
  function appendChildren(box,id) {
    const isDoc=maps.documents.has(id),children=isDoc?provisionsFor(id).filter(p=>!p.parentId):data.provisions.filter(p=>p.parentId===id);
    if(!children.length)return;
    box.append(node('h2','','Thành phần trực tiếp · '+children.length));
    const tree=node('div','mini-tree');
    children.forEach(p=>tree.append(button(p.label+(p.title?' · '+p.title:''),()=>selectNode(p.id,true),'text-action')));
    box.append(tree);
  }
  function renderViewNode(box,id) {
    const root=id===VIEW_ROOT;
    box.append(kindLine(root?'scope':'time'),node('h1','',root?'Trung ương':'Tại '+dateLabel(state.date)));
    box.append(node('p','node-summary',root?'Điểm bắt đầu để khám phá các văn bản do cơ quan trung ương ban hành trong bộ dữ liệu này.':'Ngày tra cứu dùng để chọn phiên bản nội dung và đánh dấu các mốc hiệu lực, sửa đổi, bãi bỏ đã được đối chiếu.'));
    box.append(node('p','small-note','Nút phạm vi, nút ngày và các liên kết ngữ cảnh đến văn bản phục vụ việc tra cứu. Chúng không phải quan hệ pháp lý và không được thêm vào JSON xuất.'));
    if(!root){
      const shortcuts=node('div','date-shortcuts');
      shortcuts.append(button('30/06/2025',()=>setDate('2025-06-30')),button('01/07/2025',()=>setDate('2025-07-01')));
      box.append(shortcuts,node('p','small-note','Thử hai mốc để xem thay đổi tại điểm a khoản 4 Điều 42 và các thành phần bị bãi bỏ.'));
    }
    box.append(node('h2','','Văn bản đã nạp'));
    const list=node('div','mini-tree');
    data.documents.forEach(doc=>list.append(button(doc.number+' · '+doc.title,()=>selectNode(doc.id,true),'text-action')));
    box.append(list,node('p','small-note',data.dataset.coverageNote));
  }
  function renderDocument(box,doc) {
    box.append(kindLine('document',isConsolidated(doc)?'Văn bản hợp nhất':'Văn bản'),node('h1','',doc.number),node('p','node-subtitle',doc.title));
    appendStatus(box,statusFor(doc));
    appendFacts(box,[
      ['Cơ quan',doc.issuer],
      ['Ban hành',doc.issuedDate?dateLabel(doc.issuedDate):null],
      ['Mốc hiệu lực',doc.effectiveDate?dateLabel(doc.effectiveDate):null],
      ['Xác thực',doc.authenticatedDate?dateLabel(doc.authenticatedDate):null]
    ]);
    if(isConsolidated(doc))box.append(node('p','small-note','Ngày xác thực bản hợp nhất được lưu riêng; ngày này không tạo ra mốc hiệu lực mới cho luật.'));
    if(doc.summary)box.append(node('p','node-summary',doc.summary));
    appendSourceLinks(box,doc);
    appendChildren(box,doc.id);
    if(!provisionsFor(doc.id).length)box.append(node('p','small-note','MVP đã nạp thông tin văn bản và quan hệ hợp nhất. Chưa nạp cấu trúc điều khoản của bản hợp nhất này.'));
    appendRelations(box,doc.id);
    box.append(node('p','small-note',data.dataset.coverageNote),node('p','data-id',doc.id));
  }
  function renderProvision(box,provision,explicitVersion=null) {
    const doc=documentOf(provision.id),versions=versionsFor(provision.id),active=versionAt(provision.id);
    const version=explicitVersion||(state.versionId&&maps.versions.get(state.versionId)?.provisionId===provision.id?maps.versions.get(state.versionId):null)||active||versions.find(v=>!v.validFrom)||versions[0]||null;
    box.append(kindLine(explicitVersion?'version':provision.kind,explicitVersion?'Phiên bản nội dung':undefined),node('h1','',provision.label||provision.title));
    if(provision.title)box.append(node('p','node-subtitle',provision.title));
    if(doc)box.append(button(doc.number+' · '+doc.title,()=>selectNode(doc.id,true)));
    const repeal=repealAt(provision.id),status=provisionStatus(provision);
    const detail=repeal?'Theo căn cứ đã nạp · Đang xem nội dung trước bãi bỏ':'Theo dữ liệu đã nạp · Tại '+dateLabel(state.date);
    box.append(node('hr','inspector-divider'));appendStatus(box,status,detail);
    if(versions.length>1){
      const choices=node('div','version-switch');
      versions.forEach(v=>{
        const choice=button('Từ '+dateLabel(v.validFrom),()=>{state.versionId=v.id;renderInspector();},'version-button'+(version?.id===v.id?' is-active':''));
        choice.setAttribute('aria-pressed',String(version?.id===v.id));choices.append(choice);
      });
      box.append(choices);
      const shortcuts=node('div','date-shortcuts');
      shortcuts.append(button('Xem 30/06/2025',()=>setDate('2025-06-30')),button('Xem 01/07/2025',()=>setDate('2025-07-01')));
      box.append(shortcuts);
    }
    if(version){
      let range=version.validFrom?'Từ '+dateLabel(version.validFrom):'Chưa xác định ngày bắt đầu';
      range+=version.validTo?' đến trước '+dateLabel(version.validTo):' · Chưa ghi nhận mốc kết thúc';
      box.append(node('p','small-note',range));
      if(active&&version.id!==active.id)box.append(node('p','small-note','Đang xem phiên bản khác với ngày tra cứu.'));
      else if(!active&&!repeal)box.append(node('p','small-note','Chưa có phiên bản được xác định tại ngày tra cứu. Nội dung dưới đây chỉ để đối chiếu.'));
    }
    const official=version?.contentKind==='official_excerpt';
    box.append(node('div','content-caption',official?'Trích đoạn nguồn chính thức':'Tóm tắt chuẩn hóa'));
    box.append(node('p','node-summary',version?.text||version?.summary||provision.summary||'Thành phần cấu trúc. Chọn một thành phần con để xem nội dung đã nạp.'));
    if(!official)box.append(node('p','small-note','Tóm tắt phục vụ tra cứu trong MVP. Mở bản gốc để đối chiếu nguyên văn.'));
    appendSourceLinks(box,version||provision,version?.pdfPage||provision.pdfPage);
    if(version?.evidenceIds?.length)appendEvidence(box,version.evidenceIds);
    appendChildren(box,provision.id);
    appendRelations(box,provision.id);
    if(provision.parentId)box.append(button('↑ '+entityLabel(provision.parentId),()=>selectNode(provision.parentId,true)));
    box.append(node('p','data-id',provision.id));
  }
  function renderSources(box) {
    box.append(node('h1','','Bộ dữ liệu nguồn'),node('p','node-subtitle',data.dataset.name));
    const summary=node('div','data-summary');
    [[data.documents.length,'văn bản'],[data.provisions.length,'thành phần'],[data.sources.length,'nguồn']].forEach(([number,label])=>{
      const item=node('span');item.append(node('strong','',number),document.createTextNode(' '+label));summary.append(item);
    });
    box.append(summary,node('p','small-note',data.dataset.coverageNote));
    appendFacts(box,[['Thu thập',dateLabel(data.dataset.retrievedAt)],['Phiên bản dữ liệu',data.schemaVersion],['Nội dung',state.imported?'Dữ liệu bạn đã nhập':'Bộ nguồn đi kèm MVP']]);
    if(state.imported)box.append(button('Khôi phục bộ nguồn ban đầu',restoreOriginal,'restore-button'));
    data.sources.forEach(source=>{
      const entry=node('article','source-entry');
      entry.append(node('h3','',source.title||entityLabel(source.documentId)));
      if(source.notes)entry.append(node('p','',source.notes));
      const links=node('div','source-links');
      if(source.url)links.append(link('Nguồn chính thức ↗',source.url));
      if(source.localUrl)links.append(link('Bản PDF đã lưu ↗',source.localUrl));
      entry.append(links);
      const verification={downloaded_primary_pdf:'PDF chính thức đã lưu',official_metadata_or_index:'Nguồn chính thức'};
      if(source.format)entry.append(node('div','source-meta','Định dạng: '+source.format));
      if(source.retrievedAt)entry.append(node('div','source-meta','Thu thập: '+dateLabel(source.retrievedAt)));
      if(source.verification)entry.append(node('div','source-meta',verification[source.verification]||'Thông tin đối chiếu được lưu trong JSON'));
      if(source.sha256)entry.append(node('div','source-meta','SHA-256: '+source.sha256));
      box.append(entry);
    });
    box.append(node('h2','','Dữ liệu knowledge graph'));
    box.append(node('p','small-note','JSON giữ ID ổn định, văn bản, thành phần, phiên bản, quan hệ, tác động, nguồn và bằng chứng. Bộ dữ liệu nhập được kiểm tra tham chiếu trước khi lưu trong trình duyệt.'));
    const counts=node('div','data-id');counts.textContent=arrays.map(name=>name+': '+data[name].length).join(' · ');box.append(counts);
  }
  function renderInspector() {
    if(!state.panel){$('inspector').hidden=true;return;}
    const box=$('inspector-body');box.replaceChildren();$('inspector').hidden=false;$('graph-hint').hidden=true;
    $('inspector-kicker').textContent=state.panel==='sources'?'NGUỒN & DỮ LIỆU':'CHI TIẾT NÚT';
    if(state.panel==='sources'){renderSources(box);return;}
    const id=state.selectedId;
    if([VIEW_ROOT,VIEW_TIME].includes(id)){renderViewNode(box,id);return;}
    const doc=maps.documents.get(id),provision=maps.provisions.get(id),version=maps.versions.get(id);
    if(doc)renderDocument(box,doc);
    else if(provision)renderProvision(box,provision);
    else if(version)renderProvision(box,maps.provisions.get(version.provisionId),version);
    else box.append(node('p','small-note','Nút này chưa có nội dung hiển thị.'));
  }
  function searchItems(query) {
    const q=normalized(query).trim();if(!q)return [];
    const matches=[];
    data.documents.forEach(doc=>{
      if(normalized([doc.number,doc.title,doc.summary,doc.issuer].join(' ')).includes(q))matches.push({id:doc.id,label:doc.number,title:doc.title,kind:'document'});
    });
    data.provisions.forEach(provision=>{
      if(normalized([provision.label,provision.title,provision.summary,...versionsFor(provision.id).map(v=>v.text||v.summary)].join(' ')).includes(q))matches.push({id:provision.id,label:provision.label,title:documentOf(provision.id)?.number+(provision.title?' · '+provision.title:''),kind:provision.kind});
    });
    return matches;
  }
  function hideSearch() {$('search-results').hidden=true;$('graph-search').setAttribute('aria-expanded','false');}
  function renderSearch() {
    const box=$('search-results');box.replaceChildren();state.query=$('graph-search').value;
    if(!state.query.trim()){hideSearch();return;}
    const matches=searchItems(state.query);box.hidden=false;$('graph-search').setAttribute('aria-expanded','true');
    if(!matches.length)box.append(node('div','search-empty','Không tìm thấy nội dung đã nạp.'));
    matches.slice(0,30).forEach(match=>{
      const result=button('',()=>{selectNode(match.id,true);hideSearch();},'search-result');
      result.append(node('strong','',match.label),node('small','',match.title));box.append(result);
    });
    if(matches.length>30)box.append(node('div','search-empty','Hiện 30 / '+matches.length+' kết quả. Thêm từ khóa để thu hẹp.'));
  }
  function loadDataset(candidate,imported=false) {
    data=validate(candidate);state.imported=imported;rebuildMaps();
    state.selectedId=null;state.versionId=null;state.relationId=null;state.panel=null;state.query='';
    state.date=dateValid(data.dataset.defaultAsOf)?data.dataset.defaultAsOf:'2025-07-01';
    $('as-of-date').value=state.date;$('graph-search').value='';hideSearch();$('inspector').hidden=true;
    if(!forceGraph)forceGraph=window.LegalForceGraph.create({container:$('graph-canvas'),onSelect:id=>selectNode(id)});
    graph=state.layout==='tree'&&treeGraph?treeGraph:forceGraph;
    updateLayoutControls();
    renderGraph();
  }
  function exportData() {
    const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'});
    const url=URL.createObjectURL(blob),anchor=document.createElement('a');
    anchor.href=url;anchor.download='phap-luat-graph-'+state.date+'.json';
    document.body.append(anchor);anchor.click();anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Đã xuất toàn bộ dữ liệu và bằng chứng nguồn.');
  }
  async function importFile(file) {
    if(!file)return;
    if(file.size>8*1024*1024){showMessage('Tệp quá lớn. MVP hỗ trợ JSON tối đa 8 MB.',true);$('import-file').value='';return;}
    try {
      const validated=validate(JSON.parse(await file.text()));loadDataset(validated,true);
      let saved=true;try {localStorage.setItem(STORAGE_KEY,JSON.stringify(validated));} catch {saved=false;}
      showMessage(saved?'Đã nhập dữ liệu và lưu trên trình duyệt này. Khôi phục bộ nguồn ban đầu trong mục Nguồn.':'Đã nhập dữ liệu cho phiên này; bộ nhớ trình duyệt không đủ để lưu lâu dài.');
      graph.fit();
    } catch(error) {showMessage('Không thể nhập: '+error.message,true);}
    finally {$('import-file').value='';}
  }
  function restoreOriginal() {
    try {localStorage.removeItem(STORAGE_KEY);} catch {}
    loadDataset(original,false);state.panel='sources';renderInspector();showMessage('Đã khôi phục bộ dữ liệu nguồn ban đầu.');
  }

  $('graph-search').addEventListener('input',renderSearch);
  $('graph-search').addEventListener('keydown',event=>{
    if(event.key==='Escape')hideSearch();
    if(event.key==='Enter'){const result=searchItems($('graph-search').value)[0];if(result){event.preventDefault();selectNode(result.id,true);hideSearch();}}
  });
  document.addEventListener('click',event=>{if(!event.target.closest('.search-wrap'))hideSearch();});
  $('as-of-date').addEventListener('change',event=>setDate(event.target.value));
  [['show-components','showComponents'],['show-versions','showVersions'],['show-amendments','showAmendments'],['show-repeals','showRepeals'],['show-consolidations','showConsolidations']].forEach(([id,key])=>{
    $(id).addEventListener('change',event=>{
      state[key]=event.target.checked;
      if(key==='showComponents'&&!state[key]){state.showVersions=false;$('show-versions').checked=false;}
      if(key==='showVersions'&&state[key]){state.showComponents=true;$('show-components').checked=true;}
      if((!state.showComponents&&maps.provisions.has(state.selectedId))||(!state.showVersions&&maps.versions.has(state.selectedId)))closeInspector();
      renderGraph();
    });
  });
  $('sources-button').addEventListener('click',()=>{
    if(state.panel==='sources'){closeInspector();return;}
    state.panel='sources';state.selectedId=null;graph.select(null);renderInspector();
  });
  $('close-inspector').addEventListener('click',closeInspector);
  $('layout-toggle').addEventListener('click',()=>setLayout(state.layout==='graph'?'tree':'graph'));
  $('tree-expand-all').addEventListener('click',()=>{if(state.layout==='tree'){graph.expandAll();graph.fit();}});
  $('tree-collapse-all').addEventListener('click',()=>{if(state.layout==='tree'){closeInspector();graph.collapseAll();graph.fit();}});
  $('fit-button').addEventListener('click',()=>graph?.fit());
  $('zoom-in').addEventListener('click',()=>graph?.zoomBy(1.25));
  $('zoom-out').addEventListener('click',()=>graph?.zoomBy(0.8));
  $('export-button').addEventListener('click',()=>{if(data)exportData();});
  $('import-button').addEventListener('click',()=>$('import-file').click());
  $('import-file').addEventListener('change',event=>importFile(event.target.files[0]));
  document.querySelector('.brand').addEventListener('click',event=>{event.preventDefault();closeInspector();graph?.fit();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'){closeInspector();hideSearch();$('relation-menu').open=false;}});

  // Read-only diagnostics for focused tests and future adapters.
  window.LegalGraphApp={
    validateDataset:validate,graphModel,versionAt,statusFor,provisionStatus,searchItems,
    getState:()=>({...state}),
    getDataset:()=>JSON.parse(JSON.stringify(data))
  };
  try {
    original=validate(window.LEGAL_DATA);let saved=null;
    try {saved=localStorage.getItem(STORAGE_KEY);} catch {}
    if(saved){
      try {loadDataset(JSON.parse(saved),true);}
      catch {loadDataset(original,false);showMessage('Bộ dữ liệu đã lưu không hợp lệ. Đang dùng bộ nguồn ban đầu.',true);}
    } else loadDataset(original,false);
  } catch(error) {
    showMessage('Chưa đọc được bộ dữ liệu: '+error.message,true);
    $('dataset-counter').textContent='Chưa có bộ dữ liệu hợp lệ';
    $('graph-empty').hidden=false;$('graph-empty').textContent='Nhập bộ JSON có schemaVersion 1.0 để bắt đầu.';
  }
})();
