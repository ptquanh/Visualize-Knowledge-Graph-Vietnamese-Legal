(() => {
  'use strict';
  const STORAGE_KEY = 'legal-kg-mvp-dataset-v1';
  const VIEW_ROOT = 'view:central', VIEW_TIME = 'view:time';
  const MAX_DISPLAY_NODES = 250;
  const $ = id => document.getElementById(id);
  const arrays = ['documents','provisions','versions','relations','effects','sources','evidence','assertions'];
  const colors = {root:'#283b43',jurisdiction:'#536f91',scope:'#9a5967',issuer:'#9f7f4c','document-type':'#7c699f',time:'#b77b38',document:'#287e83',part:'#7d60a8',chapter:'#6d7ca3',section:'#448d8d',subsection:'#559d8f',article:'#79529d',clause:'#79529d',point:'#79529d',paragraph:'#8b9f67',appendix:'#a3718b',version:'#a684b9'};
  const radii = {scope:12,time:9,document:10,article:6.5,clause:6,point:5.5,version:4.5};
  const kindLabels = {root:'Hệ thống',jurisdiction:'Phạm vi',issuer:'Cơ quan',documentType:'Loại văn bản',scope:'Phạm vi tra cứu',time:'Ngày tra cứu',document:'Văn bản',part:'Phần',chapter:'Chương',section:'Mục',subsection:'Tiểu mục',article:'Điều',clause:'Khoản',point:'Điểm',paragraph:'Đoạn',appendix:'Phụ lục',form:'Biểu mẫu',table:'Bảng',version:'Phiên bản'};
  const state = {layout:'graph',view:'data',date:'2025-07-01',documentId:'',detail:'all',maxNodes:MAX_DISPLAY_NODES,showMetadata:false,selectedId:null,versionId:null,relationId:null,panel:null,query:'',imported:false,showComponents:true,showVersions:false,showAmendments:true,showRepeals:true,showConsolidations:true};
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
  function emitChange() {
    if(typeof document.dispatchEvent==='function'&&typeof CustomEvent==='function')document.dispatchEvent(new CustomEvent('legalgraph:change',{detail:{state:{...state},counts:{documents:data?.documents.length||0,provisions:data?.provisions.length||0}}}));
  }
  function persistData() {
    state.imported=true;
    try {localStorage.setItem(STORAGE_KEY,JSON.stringify(data));return true;}
    catch {showMessage('Dữ liệu đang dùng trong phiên này; bộ nhớ trình duyệt đã đầy. Hãy xuất JSON để lưu lại.',true);return false;}
  }
  function setView(view) {
    if(!['data','schema'].includes(view))return;
    closeInspector();state.view=view;state.query='';$('graph-search').value='';hideSearch();
    updateLayoutControls();renderGraph();requestAnimationFrame(()=>graph.fit());
  }
  function setMetadataVisible(value) {
    state.showMetadata=!!value;$('show-metadata').checked=state.showMetadata;
    renderGraph();renderInspector();
  }
  function setDocumentFilter(id) {
    if(id&&!maps.documents.has(id))return;
    closeInspector();state.documentId=id||'';state.view='data';
    $('document-filter').value=state.documentId;updateLayoutControls();renderGraph();graph.fit();
  }
  function setStructureDepth(value) {
    if(!['all','article','structure'].includes(value))return;
    state.detail=value;closeInspector();renderGraph();graph.fit();
  }
  function setNodeLimit(value) {
    if(![250,500,1000].includes(Number(value)))return;
    state.maxNodes=Number(value);renderGraph();graph.fit();
  }

  function validate(candidate) {
    if(!candidate || typeof candidate!=='object' || Array.isArray(candidate)) throw new Error('Tệp phải chứa một đối tượng dữ liệu JSON.');
    if(typeof candidate.schemaVersion!=='string'||! /^[12]\.\d+(?:\.\d+)?$/.test(candidate.schemaVersion)) throw new Error('Phiên bản dữ liệu cần schemaVersion 1.x hoặc 2.x với các tập thực thể được hỗ trợ.');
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
    const completedParents=new Set();
    clean.provisions.forEach(p=>{const visited=new Set();let parent=p;while(parent&&!completedParents.has(parent.id)){if(visited.has(parent.id))throw new Error('Cấu trúc thành phần có vòng lặp.');if(parent.documentId!==p.documentId)throw new Error('Thành phần cha phải thuộc cùng văn bản.');visited.add(parent.id);parent=provisions.get(parent.parentId);}visited.forEach(id=>completedParents.add(id));});
    clean.versions.forEach(v=>{const owner=v.entityId||v.provisionId||v.documentId;if(!owner||(!byType.provisions.has(owner)&&!byType.documents.has(owner)))throw new Error('Phiên bản cần tham chiếu văn bản hoặc thành phần tồn tại.');if(v.provisionId)check(v.provisionId,'provisions','Phiên bản');if(v.documentId)check(v.documentId,'documents','Phiên bản');['validFrom','validTo'].forEach(k=>{if(v[k]!=null && v[k]!=='' && !dateValid(v[k]))throw new Error('Mốc ngày không hợp lệ trong '+v.id);});if(v.validFrom && v.validTo && v.validFrom>=v.validTo)throw new Error('Khoảng phiên bản cần có ngày bắt đầu trước ngày kết thúc.');if(v.contentKind && !['official_excerpt','source_excerpt','normalized_summary'].includes(v.contentKind))throw new Error('contentKind chưa được hỗ trợ: '+v.contentKind);});
    clean.relations.forEach(r=>{if(!ids.has(r.from)||!ids.has(r.to))throw new Error('Quan hệ '+r.id+' tham chiếu nút không tồn tại.');checkDate(r.effectiveDate,r.id+' · effectiveDate');checkDate(r.authenticatedDate,r.id+' · authenticatedDate');});
    clean.effects.forEach(e=>{check(e.sourceDocumentId,'documents','Tác động');check(e.targetDocumentId,'documents','Tác động');check(e.sourceProvisionId,'provisions','Tác động');check(e.targetProvisionId,'provisions','Tác động');checkDate(e.effectiveDate,e.id+' · effectiveDate');});
    clean.evidence.forEach(e=>{if(!e.sourceId)throw new Error('Bằng chứng '+e.id+' cần sourceId.');check(e.sourceId,'sources','Bằng chứng');});
    clean.assertions.forEach(a=>{if(!a.subjectId||!ids.has(a.subjectId))throw new Error('Khẳng định '+a.id+' có chủ thể không tồn tại.');if(a.objectId!=null&&a.objectId!==''&&!ids.has(a.objectId))throw new Error('Khẳng định '+a.id+' có đối tượng không tồn tại.');});
    clean.sources.forEach(source=>{check(source.documentId,'documents','Nguồn văn bản');if(source.url && !safeUrl(source.url))throw new Error('URL nguồn chỉ hỗ trợ HTTP hoặc HTTPS.');if(source.localUrl && !safeUrl(source.localUrl))throw new Error('Đường dẫn bản nguồn không hợp lệ.');});
    arrays.forEach(name=>clean[name].forEach(item=>{['sourceIds','evidenceIds'].forEach(key=>{if(item[key]!=null&&!Array.isArray(item[key]))throw new Error(key+' phải là danh sách ID.');});(item.sourceIds||[]).forEach(id=>check(id,'sources','Nguồn'));(item.evidenceIds||[]).forEach(id=>check(id,'evidence','Bằng chứng'));}));
    arrays.forEach(name=>clean[name].forEach(item=>{
      ['validFrom','validTo'].forEach(key=>checkDate(item[key],item.id+' · '+key));
      if(item.validFrom&&item.validTo&&item.validFrom>=item.validTo)throw new Error('Khoảng hiệu lực không hợp lệ: '+item.id);
      ['recordedFrom','recordedTo'].forEach(key=>{const value=item[key];if(value!=null&&value!==''&&!dateValid(value)&&(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)||!dateValid(value.slice(0,10))||!Number.isFinite(Date.parse(value))))throw new Error('Mốc ghi nhận cần ngày ISO hoặc thời điểm có múi giờ: '+item.id);});
      if(item.recordedFrom&&item.recordedTo&&Date.parse(item.recordedFrom)>=Date.parse(item.recordedTo))throw new Error('Khoảng ghi nhận không hợp lệ: '+item.id);
      if(item.metadata!=null){if(typeof item.metadata!=='object'||Array.isArray(item.metadata))throw new Error('metadata phải là đối tượng.');['name','description'].forEach(key=>{if(item.metadata[key]!=null&&(typeof item.metadata[key]!=='string'||item.metadata[key].length>20000))throw new Error('Thông tin node không hợp lệ: '+key);});['aliases','tags'].forEach(key=>{if(item.metadata[key]!=null&&(!Array.isArray(item.metadata[key])||item.metadata[key].some(x=>typeof x!=='string')))throw new Error('metadata.'+key+' phải là danh sách chuỗi.');});}
    }));
    return window.LegalKGModel?window.LegalKGModel.normalizeDataset(clean):clean;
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
    return data.versions.filter(v=>(v.entityId||v.provisionId||v.documentId)===provisionId).sort((a,b)=>text(a.validFrom).localeCompare(text(b.validFrom)));
  }
  function versionAt(provisionId,date=state.date) {
    const matches=versionsFor(provisionId).filter(v=>v.validFrom&&v.validFrom<=date&&(!v.validTo||date<v.validTo));
    return matches.length===1?matches[0]:null;
  }
  function documentOf(id) {
    if(maps.documents.has(id))return maps.documents.get(id);
    const provision=maps.provisions.get(id);if(provision)return maps.documents.get(provision.documentId);
    const version=maps.versions.get(id);if(version)return documentOf(version.entityId||version.provisionId||version.documentId);
    return null;
  }
  function entityLabel(id) {
    const viewNode=currentModel?.nodes.find(item=>item.id===id);if(viewNode?.virtual)return viewNode.label;
    if(id===VIEW_ROOT)return 'Pháp luật Việt Nam';
    if(id===VIEW_TIME)return 'Tại '+dateLabel(state.date);
    const entity=maps.all.get(id);if(!entity)return text(id);
    if(entity.entityType==='versions')return (maps.provisions.get(entity.provisionId)?.label||maps.documents.get(entity.entityId||entity.documentId)?.number||'Phiên bản')+' · '+(entity.validFrom?'từ '+dateLabel(entity.validFrom):'mốc chưa xác định');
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

  // Navigation groups belong to the projection, never to exported legal facts.
  function graphModel() {
    const model=window.LegalKGModel;
    if(!model)throw new Error('Chưa nạp được mô hình knowledge graph.');
    if(state.view==='schema'){
      const projection=model.ontologyProjection();
      projection.showMetadata=state.showMetadata;
      projection.selectedId=state.selectedId;
      projection.totalNodes=projection.totalNodes||projection.nodes.length;
      return projection;
    }
    const relationTypes=[...new Set(data.relations.map(r=>r.type))].filter(type=>
      !(type==='AMENDS'&&!state.showAmendments)&&!(type==='REPEALS'&&!state.showRepeals)&&
      !(['CONSOLIDATES','INCORPORATES_AMENDMENT_FROM'].includes(type)&&!state.showConsolidations));
    const structuralKinds=['part','chapter','section','subsection','appendix','preamble','form','table'];
    const provisionKinds=state.detail==='all'?undefined:state.detail==='article'?[...structuralKinds,'article']:structuralKinds;
    const projection=model.buildProjection(data,{date:state.date,documentId:state.documentId||null,showComponents:state.showComponents,showVersions:state.showVersions,selectedId:state.selectedId,maxNodes:state.maxNodes,provisionKinds,relationTypes,showMetadata:state.showMetadata});
    projection.showMetadata=state.showMetadata;
    projection.nodes.forEach(item=>{
      if(maps.documents.has(item.id))item.status=statusFor(maps.documents.get(item.id)).kind;
      else if(maps.provisions.has(item.id))item.status=provisionStatus(maps.provisions.get(item.id)).kind;
      else if(maps.versions.has(item.id))item.status=versionStatus(maps.versions.get(item.id));
    });
    return projection;
  }
  function renderGraph() {
    if(!data||!graph)return;
    currentModel=graphModel();
    graph.setData(currentModel);
    $('graph-counter').textContent=(state.view==='schema'?'Mô hình KG · ':'')+currentModel.nodes.length+' nút · '+currentModel.edges.length+' liên kết'+(currentModel.truncated?' · '+currentModel.totalNodes+' nút trong bộ lọc':'');
    $('dataset-counter').textContent=data.documents.length+' văn bản · '+data.provisions.length+' thành phần';
    $('date-display').textContent='Tại '+dateLabel(state.date);
    $('versions-legend').hidden=!state.showVersions;
    $('graph-hint').hidden=!!state.panel;
    $('graph-empty').hidden=true;
    $('view-context-label').textContent=state.view==='schema'?'MÔ HÌNH KNOWLEDGE GRAPH':'DỮ LIỆU ĐÃ NẠP';
    $('scope-note').textContent=state.view==='schema'?'Các lớp và quan hệ của mô hình · Chọn một lớp để khám phá':'Cấu trúc mở cho mọi loại văn bản · Phạm vi dữ liệu được ghi riêng';
    if(currentModel.truncated)showMessage('Đang vẽ '+currentModel.nodes.length+' / '+currentModel.totalNodes+' nút. Chọn một văn bản hoặc tìm kiếm để mở đúng nhánh; bản xuất giữ toàn bộ dữ liệu.');
    emitChange();
  }
  function updateLayoutControls() {
    const isTree=state.layout==='tree';
    $('graph-canvas').hidden=isTree;
    $('tree-canvas').hidden=!isTree;
    $('layout-toggle').setAttribute('aria-pressed',String(isTree));
    $('layout-toggle').setAttribute('aria-label',isTree?'Chuyển sang dạng graph':'Chuyển sang dạng cây phân cấp');
    $('layout-toggle').classList.toggle('is-active',isTree);
    $('layout-toggle-label').textContent=isTree?'Dạng graph':'Dạng cây';
    $('graph-legend').hidden=isTree||state.view==='schema';
    $('tree-note').textContent=state.view==='schema'?'Cấu trúc mô hình · Chọn lớp để xem định nghĩa và quan hệ':'Cấu trúc phân cấp · Xem quan hệ pháp lý trong chi tiết nút';
    $('tree-note').hidden=!isTree;
    $('tree-expand-all').hidden=!isTree;
    $('tree-collapse-all').hidden=!isTree;
    $('relation-menu').hidden=isTree||state.view==='schema';
    $('relation-menu').open=false;
    const hint=$('graph-hint');
    hint.querySelector('strong').textContent=state.view==='schema'?'Mô hình knowledge graph':isTree?'Cây pháp luật Việt Nam':'Khám phá pháp luật Việt Nam';
    hint.querySelector('span').textContent=state.view==='schema'?'Các lớp dữ liệu và quan hệ. Bật Thông tin node để đọc định nghĩa.':isTree?'Dùng + / − để mở nhánh. Bật Thông tin node để xem mô tả.':'Chọn nút để xem nội dung. Bật Thông tin node để xem cấu trúc.';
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
    if(![VIEW_ROOT,VIEW_TIME].includes(id)&&!maps.all.has(id)&&!currentModel?.nodes.some(item=>item.id===id))return;
    let projectionChanged=false;
    if(maps.all.has(id)&&state.view==='schema'){state.view='data';projectionChanged=true;updateLayoutControls();}
    const owner=documentOf(id);
    if(owner&&state.documentId&&owner.id!==state.documentId){state.documentId=owner.id;$('document-filter').value=owner.id;projectionChanged=true;}
    state.selectedId=id;state.versionId=maps.versions.has(id)?id:null;state.relationId=null;state.panel='node';
    if(maps.provisions.has(id)&&!state.showComponents){state.showComponents=true;$('show-components').checked=true;projectionChanged=true;}
    if(maps.versions.has(id)&&!state.showVersions){state.showVersions=true;$('show-versions').checked=true;projectionChanged=true;}
    if(projectionChanged||!currentModel?.nodes.some(item=>item.id===id))renderGraph();
    else currentModel.selectedId=id;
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
  function appendReviewBadge(box,item) {
    const review=item?.metadata?.reviewStatus||item?.reviewStatus;
    if(['unreviewed','draft','needs_review'].includes(review))box.append(node('p','review-badge','Trích xuất tự động · Chưa kiểm duyệt'));
  }
  function appendMetadata(box,id) {
    if(!state.showMetadata)return;
    const info=window.LegalKGModel.metadataFor(id,data,{date:state.date});
    if(!info)return;
    const section=node('section','node-metadata');section.setAttribute('aria-label','Thông tin node');
    section.append(node('h2','','Thông tin node'));
    appendFacts(section,[['Tên node',info.name],['Lớp / kiểu',info.typeLabel||info.type],['Định danh',id],['Trạng thái',info.virtual?'Lớp mô hình / nhóm điều hướng':info.reviewStatus],['Tên khác',(info.aliases||[]).join(', ')],['Nhãn',(info.tags||[]).join(', ')]]);
    if(info.description)section.append(node('p','metadata-value',info.description));
    if(info.virtual)section.append(node('p','small-note',info.schema?'Lớp của mô hình. Sơ đồ này giải thích schema; không phải một văn bản pháp luật.':'Nhóm điều hướng được tạo từ thuộc tính của văn bản. Nhóm này không được xuất thành một quan hệ pháp lý.'));
    if(info.fields?.length)section.append(node('p','data-id','Thuộc tính: '+info.fields.map(value=>typeof value==='string'?value:JSON.stringify(value)).join(' · ')));
    if(info.temporal){
      const t=info.temporal, interval=(from,to)=>'['+(from||'?')+', '+(to||'?')+')';
      appendFacts(section,[['Thời gian pháp lý',interval(t.validFrom,t.validTo)],['Thời gian ghi nhận',interval(t.recordedFrom,t.recordedTo)],['Nguồn / bằng chứng',(info.sourceIds?.length||0)+' / '+(info.evidenceIds?.length||0)]]);
      section.append(node('p','small-note','? là mốc chưa xác định. Thời gian ghi nhận cho biết khi nào dữ liệu được ghi vào hệ thống; ngày này không quyết định hiệu lực pháp lý.'));
    }
    if(!info.virtual){
      const details=node('details','metadata-editor'),summary=node('summary','','Sửa tên và mô tả cho lab'),form=node('form');
      const nameLabel=node('label','metadata-field','Tên node'),nameInput=node('input');nameInput.type='text';nameInput.value=info.name||'';nameInput.maxLength=200;nameInput.required=true;nameLabel.append(nameInput);
      const descLabel=node('label','metadata-field','Mô tả node'),descInput=node('textarea');descInput.value=info.description||'';descInput.rows=4;descInput.maxLength=4000;descLabel.append(descInput);
      const save=node('button','tool-button button-accent','Lưu thông tin node');save.type='submit';
      form.append(nameLabel,descLabel,save);form.addEventListener('submit',event=>{event.preventDefault();try{updateNodeMetadata(id,{name:nameInput.value,description:descInput.value});}catch(error){showMessage(error.message,true);}});
      details.append(summary,form);section.append(details);
    }
    box.append(section);
  }
  function updateNodeMetadata(id,patch) {
    const record=maps.all.get(id);if(!record)throw new Error('Chọn một node dữ liệu để chỉnh sửa.');
    const target=data[record.entityType].find(item=>item.id===id),name=text(patch.name).trim(),description=text(patch.description).trim();
    if(!name||name.length>200||description.length>4000)throw new Error('Tên node cần 1–200 ký tự; mô tả tối đa 4.000 ký tự.');
    const at=new Date().toISOString(),before={...target.metadata};
    target.metadata={...target.metadata,name,description,updatedAt:at};
    data.dataset.annotationHistory=[...(data.dataset.annotationHistory||[]),{entityId:id,recordedAt:at,before,after:{...target.metadata}}];
    window.LegalKGModel.invalidate(data);rebuildMaps();persistData();renderGraph();renderInspector();toast('Đã lưu chú thích node trên trình duyệt này. Xuất JSON để chia sẻ.');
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
      if(state.showMetadata&&item.sourceSpan){const span=item.sourceSpan;entry.append(node('div','source-meta','Vị trí nguồn: dòng '+span.lineStart+'–'+span.lineEnd+' · ký tự ['+span.start+', '+span.end+')'));
        if(source?.extractedText){const excerpt=node('details','source-excerpt'),summary=node('summary','','Xem đoạn nguồn tại vị trí này');excerpt.append(summary,node('p','',source.extractedText.slice(span.start,Math.min(span.end,span.start+4000))));if(span.end-span.start>4000)excerpt.append(node('p','small-note','Đang xem 4.000 ký tự đầu; toàn bộ ảnh nguồn được giữ trong JSON.'));entry.append(excerpt);}}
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
    const version=maps.versions.get(id);if(version)ids.add(version.entityId||version.provisionId||version.documentId);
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
    const item=currentModel?.nodes.find(value=>value.id===id),info=window.LegalKGModel.metadataFor(id,data,{date:state.date});
    box.append(kindLine(item?.kind,info?.typeLabel||kindLabels[item?.kind]||'Nhóm điều hướng'),node('h1','',item?.label||info?.name||'Pháp luật Việt Nam'));
    if(!state.showMetadata)box.append(node('p','small-note','Bật Thông tin node ở thanh công cụ để xem tên, mô tả, thuộc tính và vai trò trong knowledge graph.'));
    appendMetadata(box,id);
    const edges=(currentModel?.edges||[]).filter(edge=>edge.from===id||state.view==='schema'&&edge.to===id);
    if(edges.length){
      box.append(node('h2','',state.view==='schema'?'Các quan hệ của lớp':'Các nhánh đang hiển thị'));
      const list=node('div','mini-tree');
      edges.forEach(edge=>{const target=edge.from===id?edge.to:edge.from;list.append(button((state.view==='schema'?edge.label+' · ':'')+entityLabel(target),()=>selectNode(target,true)));});box.append(list);
    }
    if(state.view!=='schema')box.append(node('p','small-note',data.dataset.coverageNote));
  }
  function renderDocument(box,doc) {
    box.append(kindLine('document',isConsolidated(doc)?'Văn bản hợp nhất':'Văn bản'),node('h1','',doc.number),node('p','node-subtitle',doc.title));
    appendReviewBadge(box,doc);appendMetadata(box,doc.id);appendStatus(box,statusFor(doc));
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
    box.append(node('p','small-note',data.dataset.coverageNote));
  }
  function renderDocumentVersion(box,version) {
    const owner=documentOf(version.id);
    box.append(kindLine('version'),node('h1','','Ảnh nội dung văn bản'));
    if(owner)box.append(button((owner.number||'')+' · '+owner.title,()=>selectNode(owner.id,true)));
    appendReviewBadge(box,version);appendMetadata(box,version.id);
    box.append(node('div','content-caption','Nội dung từ nguồn'),node('p','node-summary',version.text||version.summary||'Chưa có nội dung văn bản.'));
    appendSourceLinks(box,version);appendEvidence(box,version.evidenceIds);
  }
  function renderProvision(box,provision,explicitVersion=null) {
    const doc=documentOf(provision.id),versions=versionsFor(provision.id),active=versionAt(provision.id);
    const version=explicitVersion||(state.versionId&&maps.versions.get(state.versionId)?.provisionId===provision.id?maps.versions.get(state.versionId):null)||active||versions.find(v=>!v.validFrom)||versions[0]||null;
    box.append(kindLine(explicitVersion?'version':provision.kind,explicitVersion?'Phiên bản nội dung':undefined),node('h1','',provision.label||provision.title));
    if(provision.title)box.append(node('p','node-subtitle',provision.title));
    if(doc)box.append(button(doc.number+' · '+doc.title,()=>selectNode(doc.id,true)));
    appendReviewBadge(box,version||provision);appendMetadata(box,explicitVersion?explicitVersion.id:provision.id);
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
    const official=['official_excerpt','source_excerpt'].includes(version?.contentKind);
    const draft=(version?.metadata?.reviewStatus||version?.reviewStatus)==='unreviewed';
    box.append(node('div','content-caption',draft?'Trích xuất từ nguồn · Chờ đối chiếu':official?'Trích đoạn nguồn chính thức':'Tóm tắt chuẩn hóa'));
    box.append(node('p','node-summary',version?.text||version?.summary||provision.text||provision.summary||'Thành phần cấu trúc. Chọn một thành phần con để xem nội dung đã nạp.'));
    if(!official)box.append(node('p','small-note','Tóm tắt phục vụ tra cứu trong MVP. Mở bản gốc để đối chiếu nguyên văn.'));
    appendSourceLinks(box,version||provision,version?.pdfPage||provision.pdfPage);
    if(version?.evidenceIds?.length)appendEvidence(box,version.evidenceIds);
    appendChildren(box,provision.id);
    appendRelations(box,provision.id);
    if(provision.parentId)box.append(button('↑ '+entityLabel(provision.parentId),()=>selectNode(provision.parentId,true)));
    if(versions.filter(v=>v.validFrom&&v.validFrom<=state.date&&(!v.validTo||state.date<v.validTo)).length>1)box.append(node('p','lab-notice','Có nhiều phiên bản trùng khoảng pháp lý. Cần đối chiếu nguồn trước khi chọn một phiên bản áp dụng.'));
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
      if(source.snapshotUrl)links.append(link('Bản HTML nguồn trong JSON ↗',source.snapshotUrl));
      entry.append(links);
      const verification={downloaded_primary_pdf:'PDF chính thức đã lưu',official_metadata_or_index:'Nguồn chính thức'};
      if(source.format)entry.append(node('div','source-meta','Định dạng: '+source.format));
      if(source.retrievedAt)entry.append(node('div','source-meta','Thu thập: '+dateLabel(source.retrievedAt)));
      if(source.verification)entry.append(node('div','source-meta',verification[source.verification]||'Thông tin đối chiếu được lưu trong JSON'));
      if(source.sha256)entry.append(node('div','source-meta','SHA-256: '+source.sha256));
      if(state.showMetadata&&source.extractedTextSha256)entry.append(node('div','source-meta','SHA-256 chuỗi trích xuất: '+source.extractedTextSha256));
      if(source.transport)entry.append(node('div','source-meta','Cách lấy nội dung: '+source.transport));
      if(source.transport==='repository_snapshot')entry.append(node('p','small-note','Bản nguồn đã thu thập và lưu cùng ứng dụng; chưa kiểm tra thay đổi mới trên website nguồn.'));
      if(state.showMetadata&&source.sourceResponseSha256)entry.append(node('div','source-meta','SHA-256 HTML nguồn: '+source.sourceResponseSha256));
      appendReviewBadge(entry,source);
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
    if([VIEW_ROOT,VIEW_TIME].includes(id)||currentModel?.nodes.some(item=>item.id===id&&item.virtual)){renderViewNode(box,id);return;}
    const doc=maps.documents.get(id),provision=maps.provisions.get(id),version=maps.versions.get(id);
    if(doc)renderDocument(box,doc);
    else if(provision)renderProvision(box,provision);
    else if(version){const owner=maps.provisions.get(version.entityId||version.provisionId);if(owner)renderProvision(box,owner,version);else renderDocumentVersion(box,version);}
    else box.append(node('p','small-note','Nút này chưa có nội dung hiển thị.'));
  }
  function searchItems(query) {
    const q=normalized(query).trim();if(!q)return [];
    const matches=[];
    data.documents.forEach(doc=>{
      if(normalized([doc.number,doc.title,doc.summary,doc.issuer,doc.metadata?.name,doc.metadata?.description,...(doc.metadata?.aliases||[])].join(' ')).includes(q))matches.push({id:doc.id,label:doc.number||doc.title,title:doc.title,kind:'document'});
    });
    data.provisions.forEach(provision=>{
      if(normalized([provision.label,provision.title,provision.summary,provision.text,provision.metadata?.name,provision.metadata?.description,...versionsFor(provision.id).map(v=>v.text||v.summary)].join(' ')).includes(q))matches.push({id:provision.id,label:provision.label,title:(documentOf(provision.id)?.number||documentOf(provision.id)?.title||'')+(provision.title?' · '+provision.title:''),kind:provision.kind});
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
    state.documentId='';state.view='data';state.detail='all';
    state.selectedId=null;state.versionId=null;state.relationId=null;state.panel=null;state.query='';
    state.date=dateValid(data.dataset.defaultAsOf)?data.dataset.defaultAsOf:'2025-07-01';
    $('as-of-date').value=state.date;$('graph-search').value='';hideSearch();$('inspector').hidden=true;
    if(!forceGraph)forceGraph=window.LegalForceGraph.create({container:$('graph-canvas'),onSelect:id=>selectNode(id)});
    graph=state.layout==='tree'&&treeGraph?treeGraph:forceGraph;
    updateLayoutControls();
    renderGraph();
  }
  function commitAnalysis(preview,overrides={}) {
    if(!preview?.dataset||!preview.document?.id)throw new Error('Chưa có kết quả phân tích để thêm.');
    const incoming=validate(preview.dataset),doc=incoming.documents.find(item=>item.id===preview.document.id);
    if(!doc)throw new Error('Kết quả phân tích thiếu văn bản chính.');
    if(overrides.title?.trim())doc.title=overrides.title.trim().slice(0,1000);
    ['type','issuer','level'].forEach(key=>{if(overrides[key]?.trim())doc[key]=overrides[key].trim().slice(0,500);});
    doc.metadata={...doc.metadata,name:(overrides.name?.trim()||doc.metadata.name||doc.title).slice(0,200),description:(overrides.description?.trim()||doc.metadata.description||'').slice(0,4000),type:doc.type||doc.metadata.type,reviewStatus:'unreviewed'};
    const before=JSON.parse(JSON.stringify(data)),existingDocument=before.documents.find(item=>item.id===doc.id);
    const incomingSources=incoming.sources.filter(item=>item.documentId===doc.id);
    const duplicate=!!existingDocument&&incomingSources.length>0&&incomingSources.every(source=>before.sources.some(known=>known.id===source.id&&(known.sha256||known.textSha256||null)===(source.sha256||source.textSha256||null)));
    if(!duplicate){
      arrays.forEach(collection=>{
        const index=new Map(before[collection].map((item,i)=>[item.id,i]));
        incoming[collection].forEach(item=>{
          if(!index.has(item.id)){index.set(item.id,before[collection].length);before[collection].push(item);return;}
          const position=index.get(item.id),previous=before[collection][position];
          if(['sources','versions','evidence'].includes(collection)){
            const signature=value=>JSON.stringify(Object.fromEntries(Object.entries(value).filter(([key])=>!['metadata','retrievedAt','recordedFrom','recordedAt','analyzedAt'].includes(key))));
            if(signature(previous)!==signature(item))throw new Error('Trùng ID nhưng khác nội dung nguồn: '+item.id+'. Hãy xuất hai bản để đối chiếu.');
            return;
          }
          const combined={...previous};
          ['sourceIds','evidenceIds'].forEach(key=>{if(previous[key]||item[key])combined[key]=[...new Set([...(previous[key]||[]),...(item[key]||[])])];});
          if(collection==='provisions'&&((previous.parentId||null)!==(item.parentId||null)||previous.documentId!==item.documentId))throw new Error('Cấu trúc cùng ID đã thay đổi; cần đối chiếu trước khi gộp: '+item.id);
          before[collection][position]=combined;
        });
      });
      const at=new Date().toISOString();
      const possibleMatches=doc.number?before.documents.filter(item=>item.id!==doc.id&&normalized(item.number)===normalized(doc.number)).map(item=>({documentId:item.id,basis:'same_document_number',status:'needs_identity_review'})):[];
      before.dataset.imports=[...(before.dataset.imports||[]),{id:preview.id||'analysis-'+at,documentId:doc.id,recordedAt:at,sourceUrl:preview.document.canonicalSourceUrl||preview.document.sourceUrl||incomingSources[0]?.url||null,sourceIds:incomingSources.map(item=>item.id),snapshotId:incoming.imports?.[0]?.snapshotId||null,parserVersion:incoming.imports?.[0]?.parserVersion||null,transport:preview.transport||null,stats:preview.stats||{},warnings:preview.warnings||[],candidateReferences:preview.candidateReferences||[],possibleMatches,reviewStatus:'unreviewed'}];
      before.dataset.baseCoverageNote=before.dataset.baseCoverageNote||before.dataset.coverageNote;
      before.dataset.coverageNote='Bộ dữ liệu lab có '+before.documents.length+' văn bản và '+before.provisions.length+' thành phần. Các kết quả trích xuất tự động được giữ ở trạng thái chưa kiểm duyệt; xem nguồn và từng phiên bản để đối chiếu.';
      const date=state.date;loadDataset(before,true);state.date=date;$('as-of-date').value=date;persistData();
    }
    state.view='data';state.documentId=doc.id;state.detail=incoming.provisions.length>100?'article':'all';state.showComponents=true;$('show-components').checked=true;state.showVersions=false;$('show-versions').checked=false;
    if(state.layout!=='tree')setLayout('tree');else{updateLayoutControls();renderGraph();}
    selectNode(doc.id,true);graph.fit();emitChange();
    showMessage(duplicate?'Văn bản và ảnh nguồn này đã có trong bộ dữ liệu. Đang mở nhánh tương ứng.':'Đã thêm cấu trúc vào graph. Dữ liệu mới chưa kiểm duyệt và đang lưu trong trình duyệt này.');
    return {documentId:doc.id,duplicate};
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
    setView,setMetadataVisible,setDocumentFilter,setStructureDepth,setNodeLimit,commitAnalysis,updateNodeMetadata,
    notify:showMessage,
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
