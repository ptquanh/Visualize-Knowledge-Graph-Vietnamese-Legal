/* Dependency-free, source-backed legal graph view. */
(function () {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  let instanceCount = 0;
  const palette = {
    root: '#283b43', scope: '#9a5967', jurisdiction: '#536f91', temporal: '#b77b38', time: '#b77b38',
    issuer: '#9f7f4c', documenttype: '#7c699f', schemaentity: '#6979aa', ontologyclass: '#6979aa',
    document: '#287e83', consolidated: '#657ba5',
    part: '#7d60a8', chapter: '#6d7ca3', section: '#448d8d', subsection: '#559d8f',
    article: '#79529d', clause: '#79529d', point: '#79529d', paragraph: '#8b9f67', appendix: '#a3718b',
    provision: '#79529d', version: '#a684b9',
  };
  const relationPalette = {
    AMENDS: '#af644c', REPEALS: '#c15c5b', CONSOLIDATES: '#63879d',
    INCORPORATES_AMENDMENT_FROM: '#63879d', HAS_VERSION: '#ae97bf',
    HAS_PART: '#b5bdc3', IN_SCOPE: '#c1b096', VIEW_CONTEXT: '#c1b096', VIEW_SCOPE: '#c1b096', VIEW_TIME: '#c1b096',
  };
  const legalRelations = new Set(['AMENDS', 'REPEALS', 'CONSOLIDATES', 'INCORPORATES_AMENDMENT_FROM']);
  const structuralTypes = new Set(['VIEW_CONTEXT', 'VIEW_SCOPE', 'VIEW_TIME', 'HAS_PART', 'HAS_VERSION']);
  const kindLabels = {
    root: 'Gốc', scope: 'Phạm vi', jurisdiction: 'Phạm vi pháp lý', time: 'Thời điểm', temporal: 'Thời gian',
    issuer: 'Cơ quan ban hành', documenttype: 'Loại văn bản', document: 'Văn bản', consolidated: 'Bản hợp nhất',
    part: 'Phần', chapter: 'Chương', section: 'Mục', subsection: 'Tiểu mục', article: 'Điều', clause: 'Khoản',
    point: 'Điểm', paragraph: 'Đoạn', appendix: 'Phụ lục', provision: 'Thành phần', version: 'Phiên bản',
    schemaentity: 'Thực thể schema', ontologyclass: 'Lớp thực thể',
  };
  function textValue(value) { return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''; }
  function normalizedKind(node) { return String(node.kind || 'provision').replace(/[\s_-]/g, '').toLowerCase(); }
  function presentation(node, showMetadata) {
    const metadata = node.metadata && typeof node.metadata === 'object' ? node.metadata : {};
    return {
      name: showMetadata && textValue(metadata.name) || textValue(node.label) || String(node.id),
      type: textValue(node.typeLabel) || textValue(metadata.type) || kindLabels[normalizedKind(node)] || textValue(node.kind) || 'Thành phần',
      description: textValue(node.description) || textValue(metadata.description),
    };
  }
  function hierarchyEdge(edge) { return edge.hierarchical !== false && !legalRelations.has(edge.type) && (structuralTypes.has(edge.type) || edge.hierarchical === true); }

  function el(name, attrs, text) {
    const element = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attrs || {})) element.setAttribute(key, String(value));
    if (text !== undefined) element.textContent = String(text);
    return element;
  }
  function hash(text) {
    let value = 2166136261;
    for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
    return value >>> 0;
  }
  function safeColor(value, fallback) {
    return typeof value === 'string' && /^(#[\da-f]{3,8}|[a-z]{3,20})$/i.test(value) ? value : fallback;
  }
  function splitLabel(value, limit) {
    const words = String(value || '').split(/\s+/), lines = [];
    let line = '';
    for (const word of words) {
      if (line && (line + ' ' + word).length > limit) { lines.push(line); line = word; }
      else line += (line ? ' ' : '') + word;
    }
    if (line) lines.push(line);
    if (lines.length > 2) return [lines[0].slice(0, limit), lines.slice(1).join(' ').slice(0, limit - 1) + '…'];
    return lines.map(line => line.length > limit ? line.slice(0, limit - 1) + '…' : line);
  }
  function create(options) {
    if (!options || !options.container) throw new Error('LegalForceGraph requires a container.');
    const container = options.container;
    const onSelect = typeof options.onSelect === 'function' ? options.onSelect : function () {};
    const prefix = 'legal-force-' + (++instanceCount) + '-';
    let width = 900, height = 640, nodes = [], edges = [], nodeMap = new Map();
    let selectedId = null, hoveredId = null, frame = null, alpha = 0, ticks = 0, showMetadata = false;
    let disposed = false, firstLayout = true, pendingFit = false, userPositioned = false;
    let transform = { x: 450, y: 320, k: 1 };
    const positions = new Map(), pointers = new Map();
    let gesture = null;

    const svg = el('svg', {
      class: 'legal-force-svg', role: 'group', tabindex: '0',
      'aria-label': 'Graph văn bản pháp luật. Kéo nền để di chuyển, cuộn để thu phóng, chọn một nút để xem chi tiết.',
      width: '100%', height: '100%',
    });
    svg.style.display = 'block';
    svg.style.touchAction = 'none';
    svg.style.userSelect = 'none';
    svg.style.cursor = 'grab';
    const style = el('style');
    style.textContent = `
      .legal-force-svg .lf-edge{fill:none;stroke-linecap:round;transition:opacity .16s,stroke-width .16s}
      .legal-force-svg .lf-edge-label{font:9px ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:1.15px;text-anchor:middle;paint-order:stroke;stroke:#fff;stroke-width:5px;stroke-linejoin:round;pointer-events:none;transition:opacity .16s}
      .legal-force-svg .lf-node{cursor:pointer;outline:none;transition:opacity .16s}
      .legal-force-svg .lf-node-label{font:500 12px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-anchor:middle;paint-order:stroke;stroke:#fff;stroke-width:4px;stroke-linejoin:round;pointer-events:all}
      .legal-force-svg .lf-node-subtitle{font:11px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-anchor:middle;fill:#8b929b;paint-order:stroke;stroke:#fff;stroke-width:4px;stroke-linejoin:round;pointer-events:all}
      .legal-force-svg .lf-node-description{font:10.5px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-anchor:middle;fill:#6f7584;paint-order:stroke;stroke:#fff;stroke-width:5px;stroke-linejoin:round;pointer-events:all}
      .legal-force-svg .lf-node[aria-pressed="true"] .lf-node-label{font-weight:650}
      .legal-force-svg .lf-node:focus .lf-halo{opacity:.2}
      .legal-force-svg .lf-node:focus .lf-dot{stroke-width:3}
      .legal-force-svg .lf-halo{transition:opacity .16s;pointer-events:none}
      .legal-force-svg .lf-dot{transition:fill .16s,stroke-width .16s}
      @media(prefers-reduced-motion:reduce){.legal-force-svg *{transition:none!important}}
    `;
    const defs = el('defs');
    const background = el('rect', { width: '100%', height: '100%', fill: '#ffffff' });
    const viewport = el('g', { class: 'lf-viewport' });
    const edgeLayer = el('g', { class: 'lf-edges', 'aria-hidden': 'true' });
    const edgeLabelLayer = el('g', { class: 'lf-edge-labels', 'aria-hidden': 'true' });
    const nodeLayer = el('g', { class: 'lf-nodes' });
    viewport.append(edgeLayer, edgeLabelLayer, nodeLayer);
    svg.append(style, defs, background, viewport);
    container.replaceChildren(svg);

    function kindOf(n) { return normalizedKind(n); }
    function isRoot(n) { return /^(root|scope|central|jurisdiction)$/.test(kindOf(n)) && n._isRoot !== false; }
    function isTime(n) { return /time|temporal|period|effect/.test(kindOf(n)); }
    function isDoc(n) { return /^(document|consolidated|consolidation)$/.test(kindOf(n)); }
    function isVersion(n) { return /version/.test(kindOf(n)); }
    function colorOf(n) {
      const kind = kindOf(n);
      const fallback = isRoot(n) ? palette.root : isTime(n) ? palette.temporal : isDoc(n) ? palette.document : palette[kind] || palette.provision;
      return safeColor(n.color, fallback);
    }
    function radiusOf(n) {
      if (Number.isFinite(n.radius)) return Math.max(4, Math.min(18, n.radius));
      return isRoot(n) ? 11 : isTime(n) ? 8 : isDoc(n) ? 9 : /^(issuer|documenttype|jurisdiction|ontologyclass|schemaentity)$/.test(kindOf(n)) ? 8 : isVersion(n) ? 5 : 6;
    }
    function markerFor(color) {
      const id = prefix + 'arrow-' + hash(color).toString(36);
      if (!defs.querySelector('#' + id)) {
        const marker = el('marker', { id, viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '5', markerHeight: '5', orient: 'auto', markerUnits: 'strokeWidth' });
        marker.append(el('path', { d: 'M0,1 L7,4 L0,7 Z', fill: color }));
        defs.append(marker);
      }
      return 'url(#' + id + ')';
    }
    function nodePoint(event) {
      const rect = svg.getBoundingClientRect();
      return { x: (event.clientX - rect.left) * width / Math.max(1, rect.width), y: (event.clientY - rect.top) * height / Math.max(1, rect.height) };
    }
    function worldPoint(point) { return { x: (point.x - transform.x) / transform.k, y: (point.y - transform.y) / transform.k }; }
    function applyTransform() { viewport.setAttribute('transform', 'translate(' + transform.x + ' ' + transform.y + ') scale(' + transform.k + ')'); }
    function zoomAt(factor, point) {
      const world = worldPoint(point), next = Math.max(0.2, Math.min(3.8, transform.k * factor));
      transform.k = next; transform.x = point.x - world.x * next; transform.y = point.y - world.y * next;
      applyTransform();
    }
    function fit() {
      if (!nodes.length || !width || !height) return;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const n of nodes) {
        const labelHalf = Math.max(32, Math.min(showMetadata ? 125 : 105, String(n.presentation.name || '').length * 3.2));
        minX = Math.min(minX, n.x - labelHalf); maxX = Math.max(maxX, n.x + labelHalf);
        minY = Math.min(minY, n.y - 24); maxY = Math.max(maxY, n.y + (showMetadata ? 90 : 58));
      }
      const pad = width < 600 ? 26 : 48;
      const availableWidth = Math.max(120, width - pad * 2), availableHeight = Math.max(160, height - pad * 2);
      const scale = Math.max(0.2, Math.min(1.32, availableWidth / Math.max(220, maxX - minX), availableHeight / Math.max(220, maxY - minY)));
      transform = { k: scale, x: width / 2 - (minX + maxX) / 2 * scale, y: height / 2 - (minY + maxY) / 2 * scale };
      applyTransform();
    }
    function updateEmphasis() {
      const focusId = hoveredId || selectedId;
      const neighboring = new Set(focusId ? [focusId] : []);
      if (focusId) for (const e of edges) if (e.from === focusId || e.to === focusId) { neighboring.add(e.from); neighboring.add(e.to); }
      for (const n of nodes) {
        const picked = n.id === selectedId, focused = n.id === focusId;
        n.element.setAttribute('opacity', focusId && !neighboring.has(n.id) ? '0.20' : '1');
        n.element.setAttribute('aria-pressed', picked ? 'true' : 'false');
        n.halo.setAttribute('opacity', picked ? '.15' : focused ? '.09' : '0');
        n.dot.setAttribute('stroke-width', picked ? '2.4' : '1.5');
        n.labelElement.setAttribute('font-weight', picked || isDoc(n) || isRoot(n) ? '650' : '500');
        if (n.descriptionElement) n.descriptionElement.setAttribute('visibility', picked || focused ? 'visible' : 'hidden');
      }
      for (const e of edges) {
        const adjacent = !focusId || e.from === focusId || e.to === focusId;
        const inactive = e.active === false;
        e.element.setAttribute('opacity', adjacent ? inactive ? '.35' : legalRelations.has(e.type) ? '.82' : '.6' : '.08');
        e.element.setAttribute('stroke-width', focusId && adjacent ? '1.8' : legalRelations.has(e.type) ? '1.15' : '0.85');
        const showLabel = Boolean(e.label) && (focusId ? adjacent : legalRelations.has(e.type));
        e.labelElement.setAttribute('opacity', showLabel ? inactive ? '.4' : '.9' : '0');
      }
    }
    function draw() {
      for (const n of nodes) {
        n.element.setAttribute('transform', 'translate(' + n.x.toFixed(2) + ' ' + n.y.toFixed(2) + ')');
        positions.set(n.id, { x: n.x, y: n.y, pinned: n.pinned });
      }
      for (const e of edges) {
        const a = nodeMap.get(e.from), b = nodeMap.get(e.to);
        const dx = b.x - a.x, dy = b.y - a.y, distance = Math.max(1, Math.hypot(dx, dy));
        const nx = -dy / distance, ny = dx / distance;
        const offset = (!hierarchyEdge(e) ? 29 : 8) * (hash(e.id) % 2 ? 1 : -1);
        const bend = Math.min(55, distance * .13) * offset / 20;
        const cx = (a.x + b.x) / 2 + nx * bend, cy = (a.y + b.y) / 2 + ny * bend;
        const startAngle = Math.atan2(cy - a.y, cx - a.x), endAngle = Math.atan2(b.y - cy, b.x - cx);
        const ax = a.x + Math.cos(startAngle) * (a.r + 3), ay = a.y + Math.sin(startAngle) * (a.r + 3);
        const bx = b.x - Math.cos(endAngle) * (b.r + 4), by = b.y - Math.sin(endAngle) * (b.r + 4);
        e.element.setAttribute('d', 'M' + ax.toFixed(2) + ',' + ay.toFixed(2) + ' Q' + cx.toFixed(2) + ',' + cy.toFixed(2) + ' ' + bx.toFixed(2) + ',' + by.toFixed(2));
        e.labelElement.setAttribute('x', ((ax + bx) / 4 + cx / 2 + nx * 7).toFixed(2));
        e.labelElement.setAttribute('y', ((ay + by) / 4 + cy / 2 + ny * 7).toFixed(2));
      }
    }
    function initialPositions(nextNodes, nextEdges) {
      const groups = [...new Set(nextNodes.filter(isDoc).map(n => n.group || n.id))];
      const cluster = new Map(groups.map((group, i) => {
        const angle = -Math.PI * .75 + i * Math.PI * 2 / Math.max(3, groups.length);
        return [group, { x: Math.cos(angle) * 245, y: Math.sin(angle) * 170 }];
      }));
      const incoming = new Map();
      for (const e of nextEdges) if (hierarchyEdge(e) && !incoming.has(e.to)) incoming.set(e.to, e.from);
      for (const n of nextNodes) n._isRoot = !incoming.has(n.id);
      const seeded = new Map();
      function position(n, depth) {
        if (seeded.has(n.id)) return seeded.get(n.id);
        const existing = positions.get(n.id);
        if (existing) { seeded.set(n.id, existing); return existing; }
        const h = hash(n.id), angle = (h % 1000) / 1000 * Math.PI * 2;
        let point;
        if (isRoot(n)) point = { x: -335, y: -210 };
        else if (isTime(n)) point = { x: -125 + (h % 3) * 95, y: -235 + (h % 7) * 10 };
        else if (isDoc(n)) point = cluster.get(n.group || n.id) || { x: Math.cos(angle) * 220, y: Math.sin(angle) * 160 };
        else {
          const parent = nextNodes.find(p => p.id === incoming.get(n.id));
          const base = depth < 8 && parent ? position(parent, depth + 1) : cluster.get(n.group) || { x: 0, y: 0 };
          const distance = isVersion(n) ? 70 : 95 + h % 55;
          point = { x: base.x + Math.cos(angle) * distance, y: base.y + Math.sin(angle) * distance };
        }
        seeded.set(n.id, point); return point;
      }
      for (const n of nextNodes) {
        const point = position(n, 0);
        n.x = point.x; n.y = point.y; n.vx = 0; n.vy = 0; n.pinned = Boolean(point.pinned);
        const group = cluster.get(n.group);
        n.anchorX = isRoot(n) ? -335 : isTime(n) ? -90 : group ? group.x : n.x;
        n.anchorY = isRoot(n) ? -210 : isTime(n) ? -215 : group ? group.y : n.y;
      }
    }
    function forceTick() {
      let energy = 0;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          let dx = b.x - a.x, dy = b.y - a.y;
          if (Math.abs(dx) + Math.abs(dy) < .1) { dx = .4; dy = .7; }
          const d2 = Math.max(100, dx * dx + dy * dy), d = Math.sqrt(d2);
          const charge = (isDoc(a) || isDoc(b) ? 1200 : 850) * alpha / d2;
          const fx = dx / d * charge, fy = dy / d * charge;
          a.vx -= fx; a.vy -= fy; b.vx += fx; b.vy += fy;
          // Give labels as well as their small circles enough breathing room.
          const minDist = isVersion(a) || isVersion(b) ? 67 : 86;
          if (d < minDist) {
            const collision = (minDist - d) * .085;
            const cx = dx / d * collision, cy = dy / d * collision;
            a.vx -= cx; a.vy -= cy; b.vx += cx; b.vy += cy;
          }
          const labelWidthA = Math.min(150, Math.max(60, String(a.presentation.name).length * 5.6));
          const labelWidthB = Math.min(150, Math.max(60, String(b.presentation.name).length * 5.6));
          if (Math.abs(dx) < (labelWidthA + labelWidthB) / 2 && Math.abs(dy) < 42 && d > minDist * .7) {
            const push = (42 - Math.abs(dy)) * .045;
            const sign = dy >= 0 ? 1 : -1;
            a.vy -= sign * push; b.vy += sign * push;
          }
        }
      }
      for (const e of edges) {
        const a = nodeMap.get(e.from), b = nodeMap.get(e.to);
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.max(1, Math.hypot(dx, dy));
        const desired = !hierarchyEdge(e) ? 200 : isDoc(a) || isDoc(b) ? 155 : isTime(a) || isRoot(a) ? 145 : isVersion(b) ? 90 : 118;
        const strength = (!hierarchyEdge(e) ? .006 : .018) * alpha;
        const force = (d - desired) * strength;
        a.vx += dx / d * force; a.vy += dy / d * force;
        b.vx -= dx / d * force; b.vy -= dy / d * force;
      }
      for (const n of nodes) {
        if (n.pinned) { n.vx = 0; n.vy = 0; continue; }
        const gravity = isRoot(n) ? .012 : isTime(n) ? .008 : .0018;
        n.vx += (n.anchorX - n.x) * gravity * alpha;
        n.vy += (n.anchorY - n.y) * gravity * alpha;
        n.vx *= .77; n.vy *= .77;
        n.x += Math.max(-8, Math.min(8, n.vx)); n.y += Math.max(-8, Math.min(8, n.vy));
        energy += n.vx * n.vx + n.vy * n.vy;
      }
      return energy;
    }
    function animate() {
      frame = null;
      if (disposed) return;
      let energy = 0;
      for (let i = 0; i < 2; i++) { energy = forceTick(); alpha *= .976; ticks++; }
      draw();
      if (pendingFit && !userPositioned && (ticks < 8 || ticks % 12 === 0 || alpha < .04)) fit();
      if (alpha > .018 && ticks < 300 && (energy > .018 || ticks < 65)) frame = requestAnimationFrame(animate);
      else { if (pendingFit && !userPositioned) fit(); pendingFit = false; }
    }
    function start(heat) {
      alpha = Math.max(alpha, heat || .45); ticks = 0;
      if (!frame) frame = requestAnimationFrame(animate);
    }
    function setData(model) {
      const previousIds = new Set(nodes.map(n => n.id));
      showMetadata = Boolean(model && model.showMetadata);
      svg.setAttribute('data-show-metadata', showMetadata ? 'true' : 'false');
      const nextNodes = Array.isArray(model && model.nodes) ? model.nodes : [];
      const seen = new Set();
      nodes = nextNodes.filter(n => n && typeof n.id === 'string' && !seen.has(n.id) && seen.add(n.id)).map(n => ({ ...n, label: String(n.label || n.id), presentation: presentation(n, showMetadata) }));
      nodeMap = new Map(nodes.map(n => [n.id, n]));
      edges = (Array.isArray(model && model.edges) ? model.edges : []).filter(e => e && nodeMap.has(e.from) && nodeMap.has(e.to) && e.from !== e.to).map((e, i) => ({ ...e, id: String(e.id || 'edge-' + i), type: String(e.type || 'HAS_PART') }));
      selectedId = model && nodeMap.has(model.selectedId) ? model.selectedId : null;
      hoveredId = null;
      edgeLayer.replaceChildren(); edgeLabelLayer.replaceChildren(); nodeLayer.replaceChildren(); defs.replaceChildren();
      initialPositions(nodes, edges);
      for (const e of edges) {
        const color = safeColor(e.color, relationPalette[e.type] || '#b8c0c8');
        e.element = el('path', { class: 'lf-edge', stroke: color, 'marker-end': markerFor(color) });
        if (e.dashed || e.active === false) e.element.setAttribute('stroke-dasharray', e.active === false ? '3 6' : '3 4');
        e.labelElement = el('text', { class: 'lf-edge-label', fill: color }, String(e.label || '').toLocaleUpperCase('vi-VN'));
        edgeLayer.append(e.element); edgeLabelLayer.append(e.labelElement);
      }
      for (const n of nodes) {
        n.r = radiusOf(n);
        const color = colorOf(n);
        const statusLabel = { future: 'Chưa đến mốc hiệu lực', active: 'Trong khoảng dữ liệu đã nạp', changed: 'Có thay đổi đã ghi nhận', repealed: 'Đã bãi bỏ theo căn cứ đã nạp', unknown: 'Chưa xác định tại ngày này', authentication: 'Ngày xác thực bản hợp nhất' }[n.status] || '';
        const title = [n.presentation.name, n.subtitle, showMetadata ? n.presentation.type : '', showMetadata ? n.presentation.description : '', statusLabel].filter(Boolean).join(' · ');
        const g = el('g', { class: 'lf-node', role: 'button', tabindex: '0', 'data-node-id': n.id, 'data-node-kind': kindOf(n), 'aria-label': title, 'aria-pressed': 'false' });
        g.append(el('title', {}, title));
        g.append(el('circle', { r: Math.max(22, n.r + 8), fill: 'transparent', class: 'lf-hit' }));
        n.halo = el('circle', { r: n.r + 12, fill: color, opacity: '0', class: 'lf-halo' });
        n.dot = el('circle', { r: n.r, fill: isVersion(n) ? '#fff' : color, stroke: color, 'stroke-width': '1.5', class: 'lf-dot' });
        if (/future|pending|chưa/i.test(String(n.status || ''))) { n.dot.setAttribute('fill', '#fff'); n.dot.setAttribute('stroke-dasharray', '3 2'); }
        const repealed = /repeal|bãi bỏ|expired/i.test(String(n.status || ''));
        if (repealed) n.dot.setAttribute('fill-opacity', '.3');
        g.append(n.halo, n.dot);
        if (repealed) g.append(el('path', { d: 'M' + (-n.r * .6) + ',' + (-n.r * .6) + ' L' + (n.r * .6) + ',' + (n.r * .6), stroke: color, 'stroke-width': '1.6', 'stroke-linecap': 'round', 'pointer-events': 'none' }));
        const lines = splitLabel(n.presentation.name, isDoc(n) ? 25 : 26);
        n.labelElement = el('text', { class: 'lf-node-label', fill: isRoot(n) ? '#243941' : color, y: n.r + 18 });
        lines.forEach((line, i) => n.labelElement.append(el('tspan', { x: '0', dy: i ? '15' : '0' }, line)));
        g.append(n.labelElement);
        const caption = showMetadata ? n.presentation.type : textValue(n.subtitle);
        if (caption) g.append(el('text', { class: 'lf-node-subtitle', x: '0', y: n.r + 19 + lines.length * 15 }, caption.length > 37 ? caption.slice(0, 36) + '…' : caption));
        if (showMetadata && n.presentation.description) {
          n.descriptionElement = el('text', { class: 'lf-node-description', x: '0', y: n.r + 34 + lines.length * 15, visibility: 'hidden' });
          splitLabel(n.presentation.description, 38).forEach((line, i) => n.descriptionElement.append(el('tspan', { x: '0', dy: i ? '13' : '0' }, line)));
          g.append(n.descriptionElement);
        }
        g.addEventListener('pointerenter', function () { if (!gesture) { hoveredId = n.id; updateEmphasis(); } });
        g.addEventListener('pointerleave', function () { if (!gesture) { hoveredId = null; updateEmphasis(); } });
        g.addEventListener('keydown', function (event) {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); select(n.id); onSelect(n.id); }
        });
        g.addEventListener('dblclick', function (event) { event.preventDefault(); event.stopPropagation(); focus(n.id); });
        n.element = g; nodeLayer.append(g);
      }
      const changedTopology = nodes.length !== previousIds.size || nodes.some(n => !previousIds.has(n.id));
      pendingFit = firstLayout || (changedTopology && !userPositioned);
      if (firstLayout) userPositioned = false;
      draw(); updateEmphasis();
      // Start from a settled deterministic arrangement, then gently relax.
      if (firstLayout) { alpha = 1; for (let i = 0; i < 80; i++) { forceTick(); alpha *= .984; } draw(); fit(); firstLayout = false; }
      if (changedTopology) start(.55); else { alpha = 0; if (frame) cancelAnimationFrame(frame); frame = null; }
    }
    function select(id) { selectedId = nodeMap.has(id) ? id : null; hoveredId = null; updateEmphasis(); }
    function focus(id) {
      const n = nodeMap.get(id); if (!n) return;
      transform.x = width / 2 - n.x * transform.k; transform.y = height / 2 - n.y * transform.k;
      userPositioned = true; pendingFit = false; applyTransform();
    }
    function onPointerDown(event) {
      if (event.button !== undefined && event.button !== 0) return;
      const point = nodePoint(event);
      pointers.set(event.pointerId, point);
      if (pointers.size === 2) {
        const values = [...pointers.values()], midpoint = { x: (values[0].x + values[1].x) / 2, y: (values[0].y + values[1].y) / 2 };
        gesture = { type: 'pinch', startDistance: Math.max(1, Math.hypot(values[1].x - values[0].x, values[1].y - values[0].y)), startScale: transform.k, world: worldPoint(midpoint), moved: true };
      } else {
        const hit = event.target.closest('[data-node-id]'), n = hit ? nodeMap.get(hit.getAttribute('data-node-id')) : null;
        const world = worldPoint(point);
        gesture = n ? { type: 'node', node: n, offsetX: n.x - world.x, offsetY: n.y - world.y, start: point, moved: false } : { type: 'pan', start: point, initialX: transform.x, initialY: transform.y, moved: false };
      }
      hoveredId = null; svg.style.cursor = 'grabbing';
      userPositioned = true; pendingFit = false;
      svg.setPointerCapture(event.pointerId);
      event.preventDefault();
    }
    function onPointerMove(event) {
      if (!gesture || !pointers.has(event.pointerId)) return;
      const point = nodePoint(event); pointers.set(event.pointerId, point);
      if (gesture.type === 'pinch' && pointers.size >= 2) {
        const p = [...pointers.values()], distance = Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y), mid = { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 };
        transform.k = Math.max(.2, Math.min(3.8, gesture.startScale * distance / gesture.startDistance));
        transform.x = mid.x - gesture.world.x * transform.k; transform.y = mid.y - gesture.world.y * transform.k; applyTransform(); return;
      }
      if (!gesture.start) return;
      const dx = point.x - gesture.start.x, dy = point.y - gesture.start.y;
      if (Math.hypot(dx, dy) > 4) gesture.moved = true;
      if (gesture.type === 'node' && gesture.moved) {
        const world = worldPoint(point), n = gesture.node;
        n.x = world.x + gesture.offsetX; n.y = world.y + gesture.offsetY; n.vx = 0; n.vy = 0; n.pinned = true;
        start(.1); draw();
      } else if (gesture.type === 'pan') { transform.x = gesture.initialX + dx; transform.y = gesture.initialY + dy; applyTransform(); }
    }
    function onPointerUp(event) {
      if (!pointers.has(event.pointerId)) return;
      pointers.delete(event.pointerId);
      try { svg.releasePointerCapture(event.pointerId); } catch (_) {}
      if (pointers.size) return;
      const finished = gesture; gesture = null; svg.style.cursor = 'grab';
      if (finished && !finished.moved && event.type !== 'pointercancel') {
        const id = finished.type === 'node' ? finished.node.id : null; select(id); onSelect(id);
      }
      updateEmphasis();
    }
    function onWheel(event) {
      event.preventDefault(); userPositioned = true; pendingFit = false;
      zoomAt(Math.exp(-Math.max(-160, Math.min(160, event.deltaY)) * .0023), nodePoint(event));
    }
    function onKeyDown(event) {
      if (event.key === '+' || event.key === '=') { event.preventDefault(); zoomBy(1.2); }
      else if (event.key === '-') { event.preventDefault(); zoomBy(1 / 1.2); }
      else if (event.key === '0') { event.preventDefault(); fit(); }
      else if (event.key === 'Escape') { select(null); onSelect(null); }
    }
    function zoomBy(factor) { userPositioned = true; pendingFit = false; zoomAt(factor, { x: width / 2, y: height / 2 }); }
    function resize() {
      const rect = container.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const oldWidth = width, oldHeight = height;
      width = Math.max(200, rect.width); height = Math.max(240, rect.height);
      svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
      if (nodes.length && !userPositioned) fit();
      else { transform.x += (width - oldWidth) / 2; transform.y += (height - oldHeight) / 2; applyTransform(); }
    }
    svg.addEventListener('pointerdown', onPointerDown);
    svg.addEventListener('pointermove', onPointerMove);
    svg.addEventListener('pointerup', onPointerUp);
    svg.addEventListener('pointercancel', onPointerUp);
    svg.addEventListener('wheel', onWheel, { passive: false });
    svg.addEventListener('keydown', onKeyDown);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (observer) observer.observe(container); else window.addEventListener('resize', resize);
    resize();

    function destroy() {
      disposed = true; if (frame) cancelAnimationFrame(frame);
      if (observer) observer.disconnect(); else window.removeEventListener('resize', resize);
      svg.remove(); positions.clear(); nodes = []; edges = [];
    }
    return { setData, select, fit, zoomBy, focus, destroy };
  }
  window.LegalForceGraph = { create };
})();
