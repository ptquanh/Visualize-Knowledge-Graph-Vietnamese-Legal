/* Source analysis workspace. All source text is rendered as text, never HTML. */
(function () {
  'use strict';

  const SAMPLE_URL = 'https://vanban.chinhphu.vn/?classid=1&docid=208421&pageid=27160';
  const SAMPLE_PDF_URL = 'https://datafiles.chinhphu.vn/cpp/files/vbpq/2023/8/luat20-2023-qh15..pdf';
  const VBPL_SAMPLE_URL = 'https://vbpl.vn/van-ban/chi-tiet/nghi-dinh-so-417-2026-nd-cp-quy-dinh-ve-quan-ly-hai-quan-doi-voi-hang-hoa-xuat-khau-nhap-khau-qua-nen-tang-thuong-mai-dien-tu--e3627160-ea32-11f1-9cde-61c29b0608f9';
  const KINDS = {part:'Phần',chapter:'Chương',section:'Mục',subsection:'Tiểu mục',article:'Điều',clause:'Khoản',point:'Điểm',paragraph:'Đoạn',appendix:'Phụ lục',form:'Biểu mẫu',table:'Bảng'};
  const state = {open:false,tab:'url',previewTab:'structure',busy:false,committing:false,preview:null,file:null,controller:null,run:0,previousFocus:null,sourceNote:''};
  const ui = {};
  const str = value => value == null ? '' : String(value);
  const number = value => (Number(value) || 0).toLocaleString('vi-VN');
  const app = () => window.LegalGraphApp;
  const byId = id => document.getElementById(id);

  function element(tag, className, content) {
    const value = document.createElement(tag);
    if (className) value.className = className;
    if (content != null) value.textContent = str(content);
    return value;
  }
  function action(label, handler, className = 'lab-button lab-button-secondary') {
    const value = element('button', className, label);
    value.type = 'button'; value.addEventListener('click', handler); return value;
  }
  function field(id, label, input, hint) {
    const wrap = element('div', 'lab-field');
    input.id = id;
    const caption = element('label', '', label); caption.htmlFor = id;
    wrap.append(caption, input);
    if (hint) {
      const help = element('p', 'lab-field-help', hint); help.id = id + '-help';
      input.setAttribute('aria-describedby', help.id); wrap.append(help);
    }
    return wrap;
  }
  function input(type = 'text', placeholder = '') {
    const value = element('input', 'lab-input'); value.type = type; value.placeholder = placeholder; return value;
  }
  function safeUrl(value) {
    try {const url = new URL(str(value).trim()); return ['https:','http:'].includes(url.protocol) ? url.href : null;} catch {return null;}
  }
  function sourceLink(label, value) {
    const url = safeUrl(value);
    if (!url) return element('span', 'lab-source-link', label);
    const link = element('a', 'lab-source-link', label);
    link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; return link;
  }
  function notify(message, error = false) {
    if (typeof app()?.notify === 'function') app().notify(message, error);
  }
  function sizeLabel(size) {
    return size >= 1024 * 1024 ? (size / (1024 * 1024)).toLocaleString('vi-VN', {maximumFractionDigits:1}) + ' MB' : Math.max(1, Math.round(size / 1024)) + ' KB';
  }
  function sourceId(value) {
    const safe = safeUrl(value); if (!safe) return null;
    const url = new URL(safe);
    if (!/(^|\.)vbpl\.vn$/i.test(url.hostname)) return null;
    for (const [key, id] of url.searchParams) if (key.toLowerCase() === 'itemid') return id;
    return null;
  }
  function knownAlternative(value) {
    const id = sourceId(value); if (!id) return null;
    const seed = window.LEGAL_DATA;
    const sources = Array.isArray(seed?.sources) ? seed.sources : [];
    const record = sources.find(source => sourceId(source.url) === id);
    if (!record?.documentId) return null;
    const source = sources.find(candidate => {
      const safe = safeUrl(candidate.url); if (!safe || candidate.documentId !== record.documentId) return false;
      const url = new URL(safe);
      return /(^|\.)chinhphu\.vn$/i.test(url.hostname) && (/\.pdf(?:$|\?)/i.test(url.pathname) || /pdf/i.test(str(candidate.format)));
    });
    return source ? {url:source.url,title:source.title,originalUrl:value} : null;
  }
  function updateAlternative() {
    if (!ui.alternative) return;
    ui.alternative.replaceChildren();
    const alternative = knownAlternative(ui.url.value);
    ui.alternative.hidden = !alternative;
    if (!alternative) return;
    ui.alternative.append(element('p', '', 'Bộ nguồn có PDF chính thức tương ứng với hồ sơ VBPL này.'));
    ui.alternative.append(action('Dùng URL PDF từ Cổng Chính phủ ↗', () => useAlternative(alternative, false), 'lab-link-button'));
  }
  function useAlternative(alternative, start) {
    setTab('url'); ui.url.value = alternative.url; ui.reader.checked = false;
    invalidatePreview();
    state.sourceNote = 'Đã chuyển từ hồ sơ VBPL sang PDF tương ứng tại Cổng Chính phủ. Nội dung sẽ được đọc mới từ URL PDF.';
    setNotice(state.sourceNote, 'info'); updateAlternative(); ui.url.focus();
    if (start) analyze();
  }
  function setNotice(message, kind = 'info', extraActions = []) {
    ui.notice.replaceChildren(); ui.notice.hidden = !message;
    ui.notice.className = 'lab-analysis-notice ' + (kind === 'error' ? 'is-error' : 'is-info');
    ui.notice.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    if (message) ui.notice.append(element('p', '', message));
    if (extraActions.length) {
      const row = element('div', 'lab-notice-actions'); extraActions.forEach(item => row.append(item)); ui.notice.append(row);
    }
  }
  function setTab(name, focus = false) {
    if (state.busy || state.committing) return;
    if (state.tab !== name) state.sourceNote = '';
    state.tab = name;
    Object.entries(ui.tabs).forEach(([key, tab]) => {
      tab.setAttribute('aria-selected', String(key === name)); tab.tabIndex = key === name ? 0 : -1;
      ui.panels[key].hidden = key !== name;
    });
    invalidatePreview();
    if (focus) (name === 'url' ? ui.url : name === 'text' ? ui.text : ui.fileInput).focus();
  }
  function invalidatePreview() {
    if (state.busy || state.committing) return;
    state.preview = null; ui.preview.replaceChildren(); renderEmptyPreview(); updateActions();
  }
  function setBusy(value) {
    state.busy = value;
    ui.sourceControls.disabled = value;
    Object.values(ui.tabs).forEach(tab => {tab.disabled = value;});
    ui.cancelAnalysis.hidden = !value;
    ui.progress.hidden = !value;
    ui.dialog.setAttribute('aria-busy', String(value));
    updateActions();
  }
  function updateActions() {
    ui.analyze.disabled = state.busy || state.committing;
    ui.analyze.textContent = state.busy ? 'Đang phân tích…' : state.preview ? 'Phân tích lại' : 'Phân tích nguồn';
    ui.commit.disabled = !state.preview || state.busy || state.committing;
    ui.commit.textContent = state.committing ? 'Đang thêm…' : 'Thêm vào graph';
    ui.close.disabled = state.committing;
    ui.footerStatus.textContent = state.preview ? 'Bản xem trước chưa được thêm vào graph.' : 'Chọn nguồn để bắt đầu.';
  }
  function cancelAnalysis(message = true) {
    if (!state.busy) return;
    state.controller?.abort(); state.controller = null; state.run += 1; setBusy(false);
    if (message) setNotice('Đã hủy phân tích. Nội dung bạn nhập vẫn được giữ.', 'info');
  }
  function validateSource() {
    if (state.tab === 'url') {
      const url = safeUrl(ui.url.value);
      if (!url) {ui.url.setCustomValidity('Nhập URL đầy đủ bắt đầu bằng https:// hoặc http://.'); ui.url.reportValidity(); return null;}
      ui.url.setCustomValidity(''); return {type:'url',url};
    }
    if (state.tab === 'text') {
      if (!ui.text.value.trim()) {ui.text.setCustomValidity('Dán nội dung văn bản cần phân tích.'); ui.text.reportValidity(); return null;}
      ui.text.setCustomValidity('');
      const sourceUrl = ui.pasteUrl.value.trim();
      if (sourceUrl && !safeUrl(sourceUrl)) {ui.pasteUrl.setCustomValidity('URL nguồn cần bắt đầu bằng https:// hoặc http://.'); ui.pasteUrl.reportValidity(); return null;}
      ui.pasteUrl.setCustomValidity(''); return {type:'text',text:ui.text.value,sourceUrl:sourceUrl || undefined};
    }
    if (!state.file) {setNotice('Chọn một tệp TXT, HTML hoặc Markdown để phân tích.', 'error'); ui.fileInput.focus(); return null;}
    return {type:'file',file:state.file};
  }
  async function analyze() {
    if (state.busy || state.committing) return;
    const source = validateSource(); if (!source) return;
    if (!window.LegalIngest) {setNotice('Bộ phân tích chưa tải xong. Hãy tải lại trang và thử lại.', 'error'); return;}
    const currentRun = ++state.run;
    state.preview = null; ui.preview.replaceChildren(); renderEmptyPreview(true);
    setNotice(''); setBusy(true);
    ui.progressText.textContent = 'Đang chuẩn bị nội dung nguồn…';
    state.controller = new AbortController();
    const options = {signal:state.controller.signal,onProgress:message => {
      if (state.run === currentRun) ui.progressText.textContent = str(message);
    }};
    try {
      let preview;
      if (source.type === 'url') preview = await window.LegalIngest.analyzeUrl(source.url, {...options,allowReader:ui.reader.checked === true});
      else if (source.type === 'text') preview = await window.LegalIngest.analyzeText(source.text, {...options,sourceUrl:source.sourceUrl,filename:'van-ban-dan.txt'});
      else preview = await window.LegalIngest.analyzeFile(source.file, options);
      if (currentRun !== state.run || options.signal.aborted) return;
      if (!preview?.document || !preview?.dataset || !Array.isArray(preview.dataset.provisions)) throw new Error('Bộ phân tích chưa trả về cấu trúc văn bản hợp lệ.');
      state.preview = preview; state.previewTab = 'structure';
      renderPreview(preview);
      if (state.sourceNote) setNotice(state.sourceNote, 'info');
      ui.previewHeading.focus({preventScroll:true});
    } catch (error) {
      if (currentRun !== state.run) return;
      if (error?.name === 'AbortError') setNotice('Đã hủy phân tích. Nội dung bạn nhập vẫn được giữ.', 'info');
      else renderAnalysisError(error, source);
      renderEmptyPreview();
    } finally {
      if (currentRun === state.run) {state.controller = null; setBusy(false);}
    }
  }
  function renderAnalysisError(error, source) {
    const actions = [];
    if (source.type === 'url' && ['READER_CONSENT_REQUIRED','SOURCE_API_REQUIRED'].includes(error?.code) && !ui.reader.checked) {
      actions.push(action('Cho phép gửi URL tới Jina Reader và thử lại', () => {ui.reader.checked = true; analyze();}, 'lab-link-button'));
    }
    const alternative = source.type === 'url' ? knownAlternative(source.url) : null;
    if (alternative) actions.push(action('Thử PDF chính thức tương ứng', () => useAlternative(alternative, true), 'lab-link-button'));
    if (Array.isArray(error?.attachmentUrls)) error.attachmentUrls.slice(0,4).forEach((url,index) => {
      if (safeUrl(url)) actions.push(action('Dùng tệp PDF ' + (index + 1), () => {setTab('url'); ui.url.value = url; ui.reader.checked = false; state.sourceNote = 'Đã chọn URL PDF đính kèm để đọc nội dung mới.'; setNotice(state.sourceNote); ui.url.focus();}, 'lab-link-button'));
    });
    actions.push(action('Dán nội dung', () => {setTab('text', true); if (!ui.pasteUrl.value && source.url) ui.pasteUrl.value = source.url;}, 'lab-link-button'));
    actions.push(action('Tải tệp TXT / HTML / MD', () => setTab('file', true), 'lab-link-button'));
    if (source.type==='url' && window.LegalVBPLSource?.parseUrl(source.url) && !window.LEGAL_SOURCE_CONFIG?.apiUrl) {
      actions.push(sourceLink('Cách kết nối dịch vụ đọc URL cho lab ↗','https://github.com/ptquanh/Visualize-Knowledge-Graph-Vietnamese-Legal/tree/main/server'));
    }
    setNotice(str(error?.message || 'Không đọc được nguồn này. Hãy thử lại hoặc dùng nội dung văn bản đã trích xuất.') + ' Nội dung nhập của bạn vẫn được giữ.', 'error', actions);
  }
  function renderEmptyPreview(loading = false) {
    ui.preview.replaceChildren();
    const box = element('div', 'lab-empty-preview');
    const icon = element('div', 'lab-preview-symbol', '◇'); icon.setAttribute('aria-hidden','true');
    box.append(icon, element('h3', '', loading ? 'Đang tạo bản xem trước' : 'Xem cấu trúc trước khi thêm'));
    box.append(element('p', '', loading ? 'Nguồn đang được đọc và tách thành các thành phần. Bạn có thể hủy mà không thay đổi graph.' : 'Chương, điều, khoản và điểm được nhận dạng từ nội dung thực tế của nguồn. Bạn sẽ xem lại cấu trúc và chỉnh thông tin node tại đây.'));
    const steps = element('ol', 'lab-preview-steps');
    ['Đọc nội dung nguồn','Kiểm tra cấu trúc và metadata','Thêm bản chưa kiểm duyệt vào graph'].forEach(label => steps.append(element('li', '', label)));
    box.append(steps); ui.preview.append(box);
  }
  function previewStats(preview) {
    const stats = preview.stats || {}, data = preview.dataset;
    const row = element('div', 'lab-stat-row');
    [[stats.provisions ?? data.provisions.length,'Thành phần'],[stats.versions ?? data.versions?.length,'Phiên bản'],[stats.relations ?? data.relations?.length,'Cạnh cấu trúc']].forEach(([value,label]) => {
      const item = element('div', 'lab-stat'); item.append(element('strong','',number(value)),element('span','',label)); row.append(item);
    });
    const kinds = stats.byKind || {};
    const labels = Object.entries(KINDS).filter(([key]) => kinds[key]).map(([key,label]) => number(kinds[key]) + ' ' + label.toLowerCase());
    const wrap = element('div', 'lab-preview-metrics'); wrap.append(row);
    if (labels.length) wrap.append(element('p', 'lab-kind-summary', labels.join(' · ')));
    return wrap;
  }
  function hierarchy(preview) {
    const wrap = element('div', 'lab-preview-tree');
    const documentTitle = element('div', 'lab-tree-document');
    documentTitle.append(element('span','lab-tree-marker','Văn bản'),element('strong','',preview.document.number || preview.document.title));
    wrap.append(documentTitle);
    const rows = preview.dataset.provisions;
    if (!rows.length) {wrap.append(element('p','lab-field-help','Chưa nhận dạng được thành phần. Hãy kiểm tra nội dung nguồn trước khi thêm.')); return wrap;}
    const known = new Set(rows.map(item => item.id)), children = new Map();
    rows.forEach(item => {const parent = known.has(item.parentId) ? item.parentId : ''; if (!children.has(parent)) children.set(parent, []); children.get(parent).push(item);});
    children.forEach(items => items.sort((a,b) => (Number(a.order)||0) - (Number(b.order)||0)));
    let count = 0; const seen = new Set(), limit = 100;
    function branch(items, depth) {
      const list = element('ul', 'lab-hierarchy');
      for (const item of items) {
        if (count >= limit || seen.has(item.id)) continue;
        seen.add(item.id); count += 1;
        const entry = element('li'), nested = children.get(item.id) || [];
        const label = str(item.label || KINDS[item.kind] || 'Thành phần') + (item.title ? ' · ' + item.title : '');
        if (nested.length) {
          const details = element('details', 'lab-tree-branch'); details.open = depth === 0 && list.children.length === 0;
          const summary = element('summary'); summary.append(element('span','',label),element('small','',number(nested.length)));
          details.append(summary, branch(nested, depth + 1)); entry.append(details);
        } else entry.append(element('span', 'lab-tree-leaf', label));
        list.append(entry);
      }
      return list;
    }
    wrap.append(branch(children.get('') || [], 0));
    if (rows.length > count) wrap.append(element('p', 'lab-field-help', 'Bản xem trước hiển thị ' + number(count) + ' / ' + number(rows.length) + ' thành phần. Khi thêm, toàn bộ cấu trúc nhận dạng được sẽ được giữ.'));
    return wrap;
  }
  function warnings(preview) {
    const wrap = element('div', 'lab-preview-warnings'), list = element('ul');
    const values = Array.isArray(preview.warnings) ? preview.warnings : [];
    values.forEach(value => list.append(element('li', '', value)));
    if (!values.length) list.append(element('li', '', 'Chưa có cảnh báo bổ sung; bản phân tích vẫn cần được đối chiếu nguồn.'));
    wrap.append(list);
    const references = Array.isArray(preview.candidateReferences) ? preview.candidateReferences : [];
    if (references.length) {
      wrap.append(element('h4', '', 'Tham chiếu gợi ý · ' + number(references.length)));
      wrap.append(element('p', 'lab-field-help', 'Số hiệu xuất hiện trong nguồn chưa tự trở thành quan hệ pháp lý. Cần xác định văn bản đích và ý nghĩa của từng tham chiếu.'));
      references.slice(0,12).forEach(reference => {
        const item = element('div', 'lab-reference');
        item.append(element('strong','',reference.number || reference.label || 'Tham chiếu'));
        if (reference.context) item.append(element('p','',reference.context)); wrap.append(item);
      });
      if (references.length > 12) wrap.append(element('p','lab-field-help','Hiện 12 tham chiếu đầu. Toàn bộ ứng viên được giữ trong dữ liệu phân tích.'));
    }
    return wrap;
  }
  function metadataEditor(preview) {
    const doc = preview.document, metadata = doc.metadata || {};
    const section = element('section', 'lab-preview-metadata');
    section.append(element('h3','','Thông tin văn bản & node'));
    section.append(element('p','lab-field-help','Tên và mô tả node là ghi chú cho lab; nội dung trích xuất từ nguồn được giữ riêng.'));
    ui.title = input('text'); ui.title.value = str(doc.title); ui.title.required = true; ui.title.maxLength = 2000;
    ui.name = input('text'); ui.name.value = str(metadata.name || [doc.number,doc.title].filter(Boolean).join(' · ')); ui.name.maxLength = 2000;
    ui.description = element('textarea','lab-input'); ui.description.rows = 3; ui.description.maxLength = 12000; ui.description.value = str(metadata.description || doc.summary);
    ui.type = input('text','Ví dụ: Luật, Nghị định, Quyết định…'); ui.type.value = str(doc.type); ui.type.maxLength = 300;
    ui.issuer = input('text','Chưa xác định'); ui.issuer.value = str(doc.issuer); ui.issuer.maxLength = 500;
    ui.level = input('text','Chưa xác định'); ui.level.value = str(doc.level || doc.scope || 'Chưa xác định'); ui.level.maxLength = 300; ui.level.setAttribute('list','lab-level-options');
    const choices = element('datalist'); choices.id = 'lab-level-options';
    ['Trung ương','Địa phương','Quốc tế','Chưa xác định'].forEach(label => {const option = element('option'); option.value = label; choices.append(option);});
    section.append(field('lab-document-title','Tên văn bản từ nguồn',ui.title));
    section.append(field('lab-node-name','Tên node cho lab',ui.name));
    section.append(field('lab-node-description','Mô tả node',ui.description));
    const grid = element('div','lab-metadata-fields');
    grid.append(field('lab-document-type','Loại văn bản',ui.type),field('lab-document-level','Phạm vi / cấp ban hành',ui.level));
    section.append(grid,field('lab-document-issuer','Cơ quan ban hành',ui.issuer),choices);
    section.append(element('p','lab-field-help','Các trường được nhận dạng tự động vẫn ở trạng thái chưa kiểm duyệt. Ngày hiệu lực của phiên bản chưa được tự suy ra.'));
    return section;
  }
  function renderPreview(preview) {
    ui.preview.replaceChildren();
    const heading = element('div', 'lab-preview-heading');
    ui.previewHeading = element('h3','','Bản xem trước'); ui.previewHeading.tabIndex = -1;
    heading.append(ui.previewHeading,element('span','review-badge','Chưa kiểm duyệt'));
    ui.preview.append(heading,element('p','lab-preview-document-name',preview.document.title));
    const ownNumber=str(preview.document.number).replace(/\s+/g,'').toUpperCase();
    const sameNumber=ownNumber&&(app()?.getDataset?.()?.documents||[]).some(doc=>doc.id!==preview.document.id&&str(doc.number).replace(/\s+/g,'').toUpperCase()===ownNumber);
    if(sameNumber)ui.preview.append(element('p','lab-match-note','Đã có văn bản cùng số hiệu '+preview.document.number+' trong graph. Bản trích xuất này được giữ riêng để đối chiếu; hệ thống chưa tự gộp danh tính.'));
    ui.preview.append(previewStats(preview));
    const transports = {direct_cors:'Đọc trực tiếp từ URL',jina_reader:'Trích xuất qua Jina Reader',local_file:'Tệp được đọc tại trình duyệt',local_paste:'Nội dung được dán',repository_snapshot:'Bản nguồn VBPL đã thu thập',lab_source_api:'Đọc qua dịch vụ nguồn của lab'};
    const provenance = element('div','lab-preview-provenance');
    provenance.append(element('span','',transports[preview.transport] || 'Nội dung nguồn đã phân tích'));
    const url = preview.resolvedContentUrl || preview.document.canonicalSourceUrl || preview.dataset.sources?.find(source=>source.url)?.url;
    if (url) provenance.append(sourceLink('Mở nguồn ↗',url));
    ui.preview.append(provenance);
    if (preview.transport==='repository_snapshot') {
      const captured=preview.capturedAt ? new Date(preview.capturedAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})+' (UTC+7)' : 'chưa rõ thời điểm';
      ui.preview.append(element('p','lab-match-note','Đang phân tích bản HTML của nguồn được thu thập lúc '+captured+'. Bản này được lưu cùng ứng dụng; chưa kiểm tra thay đổi mới trên VBPL.'));
    }
    if (preview.fallback) ui.preview.append(element('p','lab-match-note','Dịch vụ nguồn chưa đọc được URL trong lần này. Đang dùng bản đã thu thập: '+str(preview.fallback.message)));
    const tabs = element('div','lab-preview-tabs'); tabs.setAttribute('role','tablist'); tabs.setAttribute('aria-label','Nội dung xem trước');
    const content = element('div','lab-preview-pane'); content.id = 'lab-preview-pane'; content.setAttribute('role','tabpanel');
    const entries = [['structure','Cấu trúc'],['source','Văn bản nguồn'],['warnings','Cần rà soát' + (preview.warnings?.length ? ' · ' + preview.warnings.length : '')]];
    const buttons = new Map();
    const show = key => {
      state.previewTab = key;
      buttons.forEach((tab,id) => {tab.setAttribute('aria-selected',String(id===key)); tab.tabIndex=id===key?0:-1;});
      content.replaceChildren(); content.setAttribute('aria-labelledby','lab-preview-tab-'+key);
      if (key === 'structure') content.append(hierarchy(preview));
      else if (key === 'warnings') content.append(warnings(preview));
      else {
        const text = str(preview.sourceText), max = 24000;
        content.append(element('p','lab-field-help','Nội dung trích xuất chưa kiểm duyệt · ' + number(text.length) + ' ký tự.'));
        const source = element('pre','lab-source-excerpt',text.slice(0,max)); source.tabIndex = 0; content.append(source);
        if (text.length>max) content.append(element('p','lab-field-help','Hiện '+number(max)+' ký tự đầu; toàn bộ nội dung được giữ trong bản phân tích.'));
      }
    };
    entries.forEach(([key,label]) => {
      const tab = action(label,()=>show(key),'lab-preview-tab'); tab.id='lab-preview-tab-'+key; tab.setAttribute('role','tab'); tab.setAttribute('aria-controls',content.id);
      buttons.set(key,tab); tabs.append(tab);
    });
    tabs.addEventListener('keydown',event=>handleTabKeys(event,[...buttons.values()],key=>{show(entries[key][0]);}));
    ui.preview.append(tabs,content,metadataEditor(preview)); show(state.previewTab);
  }
  async function commit() {
    if (!state.preview || state.busy || state.committing) return;
    if (!ui.title.value.trim()) {ui.title.setCustomValidity('Nhập tên văn bản trước khi thêm.'); ui.title.reportValidity(); return;}
    ui.title.setCustomValidity('');
    if (typeof app()?.commitAnalysis !== 'function') {setNotice('Chức năng thêm vào graph chưa sẵn sàng. Bản xem trước của bạn vẫn được giữ.', 'error'); return;}
    state.committing=true; updateActions();
    try {
      const result=await app().commitAnalysis(state.preview,{title:ui.title.value.trim(),name:ui.name.value.trim(),description:ui.description.value.trim(),type:ui.type.value.trim(),issuer:ui.issuer.value.trim(),level:ui.level.value.trim()});
      if (!result?.documentId) throw new Error('Chưa xác nhận được văn bản đã thêm. Hãy thử lại; bản xem trước vẫn được giữ.');
      state.committing=false; close();
      notify(result.duplicate?'Đã mở văn bản tương ứng trong graph.':'Đã thêm bản phân tích vào graph · Chưa kiểm duyệt.');
      state.preview=null; renderEmptyPreview(); updateActions();
    } catch(error) {
      state.committing=false; setNotice('Chưa thêm được vào graph: '+str(error?.message||error), 'error'); updateActions();
    }
  }
  function selectFile(file) {
    if (!file || state.busy) return;
    const max=window.LegalIngest?.limits?.maxBytes || 8*1024*1024;
    if (file.size>max) {setNotice('Tệp vượt quá giới hạn '+sizeLabel(max)+'. Hãy chọn tệp nhỏ hơn.', 'error'); return;}
    if (!/\.(txt|html?|md|markdown)$/i.test(file.name||'') && !/^(text\/plain|text\/html|text\/markdown)$/i.test(file.type||'')) {
      setNotice('Chọn tệp TXT, HTML hoặc Markdown. Với PDF, dùng URL công khai ở tab URL hoặc xuất nội dung ra TXT.', 'error'); return;
    }
    state.file=file; ui.fileName.textContent=file.name; ui.fileInfo.textContent=sizeLabel(file.size)+' · Được đọc trong trình duyệt';
    ui.fileBox.classList.add('has-file'); setNotice(''); invalidatePreview();
  }
  function handleTabKeys(event,tabs,choose) {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    const current=tabs.indexOf(document.activeElement); if (current<0) return;
    event.preventDefault();
    const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(current+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
    choose(next); tabs[next].focus();
  }
  function build() {
    ui.dialog=element('dialog','source-lab-dialog'); ui.dialog.id='source-analysis-dialog';
    ui.dialog.setAttribute('aria-labelledby','lab-dialog-title'); ui.dialog.setAttribute('aria-describedby','lab-dialog-description');
    const shell=element('div','lab-dialog-shell'), header=element('header','lab-dialog-header'), headings=element('div');
    headings.append(element('p','lab-eyebrow','THÊM DỮ LIỆU VÀO KHÔNG GIAN LAB'));
    const title=element('h2','','Phân tích nguồn'); title.id='lab-dialog-title';
    const description=element('p','','Đọc nguồn, kiểm tra cấu trúc và xem trước các node trước khi thêm.'); description.id='lab-dialog-description';
    headings.append(title,description);
    ui.close=action('×',close,'lab-close'); ui.close.setAttribute('aria-label','Đóng phân tích nguồn'); header.append(headings,ui.close);
    const main=element('div','lab-modal-main'), source=element('section','lab-source-side'); source.setAttribute('aria-label','Nguồn cần phân tích');
    const tabs=element('div','lab-source-tabs'); tabs.setAttribute('role','tablist'); tabs.setAttribute('aria-label','Cách nhập nguồn');
    ui.tabs={};ui.panels={};
    [['url','URL công khai'],['text','Dán nội dung'],['file','Tải tệp']].forEach(([key,label])=>{
      const tab=action(label,()=>setTab(key),'lab-source-tab'); tab.id='lab-source-tab-'+key; tab.setAttribute('role','tab'); tab.setAttribute('aria-selected',String(key==='url')); tab.setAttribute('aria-controls','lab-source-panel-'+key); tab.tabIndex=key==='url'?0:-1; ui.tabs[key]=tab; tabs.append(tab);
      const panel=element('div','lab-source-panel'); panel.id='lab-source-panel-'+key; panel.setAttribute('role','tabpanel'); panel.setAttribute('aria-labelledby',tab.id); panel.hidden=key!=='url'; ui.panels[key]=panel;
    });
    tabs.addEventListener('keydown',event=>handleTabKeys(event,Object.values(ui.tabs),index=>setTab(['url','text','file'][index])));
    source.append(tabs); ui.sourceControls=element('fieldset','lab-source-controls');
    const legend=element('legend','sr-only','Nội dung nguồn'); ui.sourceControls.append(legend);
    ui.url=input('url','https://vbpl.vn/… hoặc URL PDF'); ui.url.autocomplete='off'; ui.url.spellcheck=false;
    ui.panels.url.append(field('lab-source-url','URL của văn bản',ui.url,'Dùng URL toàn văn HTML hoặc PDF có thể truy cập công khai.'));
    const samples=element('div','lab-sample-links');
    samples.append(action('Thử URL VBPL · Nghị định 417/2026/NĐ-CP',()=>{ui.url.value=VBPL_SAMPLE_URL;ui.reader.checked=false;state.sourceNote='';invalidatePreview();setNotice('Đã điền URL VBPL. Khi chưa kết nối API của lab, ứng dụng phân tích bản HTML đã thu thập, có ghi rõ thời điểm nguồn.');updateAlternative();ui.url.focus();},'lab-sample-button'));
    samples.append(action('Thử hồ sơ Luật Giao dịch điện tử 20/2023/QH15',()=>{ui.url.value=SAMPLE_URL;ui.reader.checked=false;state.sourceNote='';invalidatePreview();setNotice('Đã điền hồ sơ chính thức. Bộ phân tích có thể đọc PDF được hồ sơ liên kết; hãy cho phép Jina Reader nếu nguồn không đọc trực tiếp được.');updateAlternative();ui.url.focus();},'lab-sample-button'));
    samples.append(action('Dùng URL PDF trực tiếp',()=>{ui.url.value=SAMPLE_PDF_URL;ui.reader.checked=false;state.sourceNote='';invalidatePreview();setNotice('Đã điền URL PDF chính thức. PDF có thể cần tùy chọn Jina Reader để trích xuất văn bản.');updateAlternative();ui.url.focus();},'lab-sample-button'));
    ui.panels.url.append(samples);
    const consent=element('label','lab-reader-consent'); ui.reader=input('checkbox'); ui.reader.id='lab-allow-reader'; ui.reader.checked=false;
    const consentText=element('span'); consentText.append(element('strong','','Cho phép gửi URL công khai này tới Jina Reader'),element('small','','Dịch vụ bên thứ ba được thử khi trình duyệt không đọc trực tiếp được nguồn. Chỉ URL được gửi; nội dung dán và tệp tải lên được xử lý tại trình duyệt.'));
    consent.append(ui.reader,consentText); ui.panels.url.append(consent);
    ui.alternative=element('div','lab-known-alternative');ui.alternative.hidden=true;ui.panels.url.append(ui.alternative);
    ui.text=element('textarea','lab-input lab-text-input');ui.text.rows=11;ui.text.placeholder='Dán tiêu đề và nội dung văn bản, bao gồm các dòng Chương, Điều, Khoản…';ui.text.spellcheck=false;
    ui.pasteUrl=input('url','https://…');ui.pasteUrl.autocomplete='off';ui.pasteUrl.spellcheck=false;
    ui.panels.text.append(field('lab-source-text','Nội dung văn bản',ui.text),field('lab-paste-url','URL nguồn (không bắt buộc)',ui.pasteUrl,'URL được lưu làm căn cứ nguồn; nội dung được phân tích là phần bạn đã dán.'));
    ui.fileInput=input('file');ui.fileInput.accept='.txt,.html,.htm,.md,.markdown,text/plain,text/html,text/markdown';ui.fileInput.className='lab-file-input';
    ui.fileBox=element('div','lab-file-drop');ui.fileBox.tabIndex=0;ui.fileBox.setAttribute('role','button');ui.fileBox.setAttribute('aria-label','Chọn hoặc thả tệp TXT, HTML, Markdown');
    ui.fileName=element('strong','','Chọn hoặc kéo tệp vào đây');ui.fileInfo=element('span','','TXT, HTML, Markdown · Tối đa 8 MB');
    ui.fileBox.append(element('span','lab-file-symbol','↑'),ui.fileName,ui.fileInfo);
    ui.panels.file.append(ui.fileBox,field('lab-source-file','Tệp văn bản',ui.fileInput),element('p','lab-field-help','Tệp được đọc tại trình duyệt. PDF tại máy cần được xuất ra TXT/HTML; để đọc PDF công khai, dùng tab URL.'));
    Object.values(ui.panels).forEach(panel=>ui.sourceControls.append(panel));source.append(ui.sourceControls);
    ui.progress=element('div','lab-progress');ui.progress.hidden=true;ui.progress.setAttribute('role','status');ui.progress.setAttribute('aria-live','polite');
    const spinner=element('span','lab-spinner');spinner.setAttribute('aria-hidden','true');ui.progressText=element('span','','');ui.cancelAnalysis=action('Hủy',()=>cancelAnalysis(),'lab-link-button');
    ui.progress.append(spinner,ui.progressText,ui.cancelAnalysis);source.append(ui.progress);
    ui.notice=element('div','lab-analysis-notice');ui.notice.hidden=true;source.append(ui.notice);
    const sourceFootnote=element('p','lab-source-footnote','Phân tích chỉ tạo bản trích xuất chưa kiểm duyệt. Quan hệ pháp lý và hiệu lực cần có căn cứ riêng.');source.append(sourceFootnote);
    ui.preview=element('section','lab-preview-side');ui.preview.setAttribute('aria-label','Bản xem trước phân tích');main.append(source,ui.preview);
    const footer=element('footer','lab-dialog-footer');ui.footerStatus=element('p','');
    const footerActions=element('div','lab-footer-actions');ui.analyze=action('Phân tích nguồn',analyze,'lab-button lab-button-secondary');ui.commit=action('Thêm vào graph',commit,'lab-button lab-button-primary');
    footerActions.append(ui.analyze,ui.commit);footer.append(ui.footerStatus,footerActions);shell.append(header,main,footer);ui.dialog.append(shell);document.body.append(ui.dialog);
    ui.url.addEventListener('input',()=>{ui.url.setCustomValidity('');ui.reader.checked=false;state.sourceNote='';ui.alternative.hidden=true;invalidatePreview();});
    ui.url.addEventListener('blur',updateAlternative);ui.url.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();analyze();}});
    ui.reader.addEventListener('change',invalidatePreview);
    [ui.text,ui.pasteUrl].forEach(control=>control.addEventListener('input',()=>{control.setCustomValidity('');state.sourceNote='';invalidatePreview();}));
    ui.fileInput.addEventListener('change',event=>selectFile(event.target.files[0]));ui.fileBox.addEventListener('click',()=>ui.fileInput.click());
    ui.fileBox.addEventListener('keydown',event=>{if(['Enter',' '].includes(event.key)){event.preventDefault();ui.fileInput.click();}});
    ['dragenter','dragover'].forEach(type=>ui.fileBox.addEventListener(type,event=>{event.preventDefault();if(!state.busy)ui.fileBox.classList.add('is-dragging');}));
    ['dragleave','drop'].forEach(type=>ui.fileBox.addEventListener(type,event=>{event.preventDefault();ui.fileBox.classList.remove('is-dragging');}));
    ui.fileBox.addEventListener('drop',event=>selectFile(event.dataTransfer?.files[0]));
    ui.dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
    ui.dialog.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();close();return;}
      if(event.key!=='Tab')return;
      const focusable=[...ui.dialog.querySelectorAll('button,input,textarea,select,summary,a[href],[tabindex]')].filter(control=>!control.disabled&&control.tabIndex>=0&&control.getClientRects().length);
      const first=focusable[0],last=focusable.at(-1);
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
    },true);
    renderEmptyPreview();updateActions();
  }
  function open() {
    if (!ui.dialog) build();
    if(state.open)return;
    state.previousFocus=document.activeElement;state.open=true;
    if(typeof ui.dialog.showModal==='function')ui.dialog.showModal();
    else {ui.dialog.setAttribute('open','');ui.dialog.setAttribute('aria-modal','true');}
    document.body.classList.add('source-lab-open');updateAlternative();
    requestAnimationFrame(()=>{(state.tab==='url'?ui.url:state.tab==='text'?ui.text:ui.fileInput).focus();});
  }
  function close() {
    if(!state.open||state.committing)return;
    cancelAnalysis(false);state.open=false;
    if(typeof ui.dialog.close==='function')ui.dialog.close();else ui.dialog.removeAttribute('open');
    document.body.classList.remove('source-lab-open');
    if(state.previousFocus?.isConnected)state.previousFocus.focus();
  }
  function syncControls(event) {
    const current=event?.detail?.state||app()?.getState?.();if(!current)return;
    const schema=byId('schema-button');if(schema){schema.setAttribute('aria-pressed',String(current.view==='schema'));schema.textContent=current.view==='schema'?'← Dữ liệu đã nạp':'Mô hình KG';}
    const metadata=byId('show-metadata');if(metadata)metadata.checked=!!current.showMetadata;
    const depth=byId('structure-depth');if(depth){depth.value=current.detail||'all';depth.disabled=current.view==='schema';}
    const limit=byId('node-limit');if(limit){limit.value=String(current.maxNodes||250);limit.disabled=current.view==='schema';}
    const filter=byId('document-filter');
    if(filter){
      const docs=app()?.getDataset?.()?.documents||[];
      const signature=JSON.stringify(docs.map(doc=>[doc.id,doc.number,doc.title,doc.metadata?.name,doc.metadata?.reviewStatus]));
      if(filter.dataset.labSignature!==signature){
        filter.replaceChildren();const all=element('option','','Tất cả văn bản đã nạp');all.value='';filter.append(all);
        docs.forEach(doc=>{const label=[doc.number,doc.title||doc.id].filter(Boolean).join(' · ');const option=element('option','',label+(doc.metadata?.reviewStatus==='unreviewed'?' · Trích xuất chưa duyệt':''));option.value=doc.id;filter.append(option);});
        filter.dataset.labSignature=signature;
      }
      filter.value=current.documentId||'';filter.disabled=current.view==='schema';
    }
  }
  function invoke(method,value){if(typeof app()?.[method]==='function')app()[method](value);}
  byId('analyze-button')?.addEventListener('click',open);
  byId('schema-button')?.addEventListener('click',()=>invoke('setView',app()?.getState?.().view==='schema'?'data':'schema'));
  byId('show-metadata')?.addEventListener('change',event=>invoke('setMetadataVisible',event.target.checked));
  byId('document-filter')?.addEventListener('change',event=>invoke('setDocumentFilter',event.target.value));
  byId('structure-depth')?.addEventListener('change',event=>invoke('setStructureDepth',event.target.value));
  byId('node-limit')?.addEventListener('change',event=>invoke('setNodeLimit',event.target.value));
  document.addEventListener('legalgraph:change',syncControls);syncControls();
  window.LegalSourceLab=Object.freeze({open,close});
})();
