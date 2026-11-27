/* Deterministic, collapsible hierarchy view of the same legal graph model. */
(function () {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const structuralTypes = new Set(['VIEW_CONTEXT', 'HAS_PART', 'HAS_VERSION']);
  const legalRelations = new Set(['AMENDS', 'REPEALS', 'CONSOLIDATES', 'INCORPORATES_AMENDMENT_FROM']);
  const kindLabels = {
    root: 'Gốc', scope: 'Phạm vi', jurisdiction: 'Phạm vi pháp lý', time: 'Thời điểm', temporal: 'Thời gian',
    issuer: 'Cơ quan ban hành', documenttype: 'Loại văn bản', document: 'Văn bản', consolidated: 'Bản hợp nhất',
    part: 'Phần', chapter: 'Chương', section: 'Mục', subsection: 'Tiểu mục', article: 'Điều', clause: 'Khoản',
    point: 'Điểm', paragraph: 'Đoạn', appendix: 'Phụ lục', provision: 'Thành phần', version: 'Phiên bản',
    schemaentity: 'Thực thể schema', ontologyclass: 'Lớp thực thể',
  };
  const levelColors = [
    { fill: '#253346', stroke: '#253346', text: '#ffffff', secondary: '#e0e6ef' },
    { fill: '#91a0b5', stroke: '#91a0b5', text: '#ffffff', secondary: '#f0f3f8' },
    { fill: '#8587e7', stroke: '#797cdd', text: '#ffffff', secondary: '#f2f2ff' },
    { fill: '#d4dafa', stroke: '#c8d0f2', text: '#34405d', secondary: '#68728e' },
    { fill: '#e3e7fc', stroke: '#d5dcf5', text: '#3d4864', secondary: '#727c94' },
    { fill: '#edf0fd', stroke: '#dce2f6', text: '#46516c', secondary: '#7c859b' },
  ];
  const statusLabels = {
    future: 'Chưa đến mốc hiệu lực', active: 'Theo dữ liệu đã nạp',
    changed: 'Có thay đổi đã ghi nhận', repealed: 'Đã bãi bỏ theo căn cứ đã nạp',
    unknown: 'Chưa xác định tại ngày này', authentication: 'Bản hợp nhất',
  };

  function numberOr(value, fallback) { return Number.isFinite(value) ? value : fallback; }
  function idSet(value) { return value && typeof value !== 'string' && typeof value[Symbol.iterator] === 'function' ? new Set(value) : new Set(); }
  function textValue(value) { return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''; }
  function normalizedKind(node) { return String(node.kind || 'provision').replace(/[\s_-]/g, '').toLowerCase(); }
  function isDocument(node) { return /^(document|consolidated|consolidation)$/.test(normalizedKind(node)); }
  function presentation(node, showMetadata) {
    const metadata = node.metadata && typeof node.metadata === 'object' ? node.metadata : {};
    return {
      name: showMetadata && textValue(metadata.name) || textValue(node.label) || String(node.id),
      type: textValue(node.typeLabel) || textValue(metadata.type) || kindLabels[normalizedKind(node)] || textValue(node.kind) || 'Thành phần',
      description: textValue(node.description) || textValue(metadata.description),
    };
  }
  function hierarchyEdge(edge) { return edge.hierarchical !== false && !legalRelations.has(edge.type) && (structuralTypes.has(edge.type) || edge.hierarchical === true); }
  function nodeColor(node) {
    const kind = normalizedKind(node);
    if (node.depth === 0 || kind === 'root' || kind === 'jurisdiction') return levelColors[0];
    if (kind === 'scope' || kind === 'time') return levelColors[1];
    if (kind === 'issuer') return { fill: '#8292b1', stroke: '#7888a7', text: '#ffffff', secondary: '#edf1fa' };
    if (kind === 'documenttype') return { fill: '#b0a8de', stroke: '#a198d4', text: '#ffffff', secondary: '#f5f3ff' };
    if (isDocument(node)) return levelColors[2];
    if (node.documentDepth !== null) return levelColors[Math.min(5, 2 + node.documentDepth)];
    return levelColors[Math.min(node.depth, levelColors.length - 1)];
  }
  function cardSize(node, options) {
    const kind = normalizedKind(node);
    const wide = /^(root|jurisdiction|issuer|documenttype|document|scope|time|ontologyclass|schemaentity)$/.test(kind);
    const detail = presentation(node, options.showMetadata);
    const richHeight = detail.description ? 126 : 104;
    return {
      width: Math.max(100, numberOr(options.cardWidth, options.showMetadata ? wide ? 220 : 196 : wide ? 180 : 150)),
      height: Math.max(56, numberOr(options.cardHeight, options.showMetadata ? richHeight : kind === 'document' || /issuer|documenttype|ontologyclass|schemaentity/.test(kind) ? 88 : 74)),
    };
  }

  /**
   * Pure layout helper. x is the card center; y is its top edge.
   * No input records are mutated. parentById/childrenById are Maps,
   * visibleIds is a Set, and allNodes includes hidden descendants.
   */
  function layout(model, options) {
    options = { ...(options || {}) };
    model = model || {};
    if (options.showMetadata === undefined) options.showMetadata = Boolean(model.showMetadata);
    const sourceNodes = Array.isArray(model.nodes) ? model.nodes : [];
    const sourceEdges = Array.isArray(model.edges) ? model.edges : [];
    const allNodes = [], nodeMap = new Map(), inputOrder = new Map();
    sourceNodes.forEach(function (item, index) {
      if (!item || typeof item.id !== 'string' || nodeMap.has(item.id)) return;
      const node = { ...item, label: String(item.label || item.id), presentation: presentation(item, options.showMetadata), ...cardSize(item, options) };
      allNodes.push(node); nodeMap.set(node.id, node); inputOrder.set(node.id, index);
    });
    const parentById = new Map(), childrenById = new Map(allNodes.map(n => [n.id, []]));
    const parentEdge = new Map();
    const candidates = sourceEdges.map((edge, index) => ({ edge, index })).filter(function (entry) {
      const edge = entry.edge;
      return edge && hierarchyEdge(edge) && edge.from !== edge.to && nodeMap.has(edge.from) && nodeMap.has(edge.to);
    }).sort(function (a, b) {
      const pa = a.edge.type === 'VIEW_CONTEXT' ? 1 : 0, pb = b.edge.type === 'VIEW_CONTEXT' ? 1 : 0;
      return pa - pb || a.index - b.index;
    });
    for (const entry of candidates) {
      const edge = entry.edge;
      if (parentById.has(edge.to)) continue;
      let cursor = edge.from, cycle = false;
      const seen = new Set([edge.to]);
      while (cursor !== undefined) {
        if (seen.has(cursor)) { cycle = true; break; }
        seen.add(cursor); cursor = parentById.get(cursor);
      }
      if (cycle) continue;
      parentById.set(edge.to, edge.from);
      parentEdge.set(edge.to, { ...edge, id: String(edge.id || 'tree:' + edge.from + ':' + edge.to) });
    }
    for (const [child, parent] of parentById) childrenById.get(parent).push(child);
    function compareIds(a, b) {
      const na = nodeMap.get(a), nb = nodeMap.get(b);
      if (Number.isFinite(na.order) && Number.isFinite(nb.order) && na.order !== nb.order) return na.order - nb.order;
      return inputOrder.get(a) - inputOrder.get(b);
    }
    for (const list of childrenById.values()) list.sort(compareIds);
    const roots = allNodes.filter(n => !parentById.has(n.id)).map(n => n.id).sort(compareIds);
    const collapsedIds = idSet(options.collapsedIds), expandedIds = idSet(options.expandedIds);
    const collapseDepth = Number.isFinite(options.defaultCollapseDepth) ? options.defaultCollapseDepth : null;
    function describe(id, depth, documentDepth) {
      const node = nodeMap.get(id), children = childrenById.get(id);
      const navigationKind = /^(root|jurisdiction|scope|issuer|documenttype|time|temporal)$/.test(normalizedKind(node));
      node.documentDepth = isDocument(node) ? 0 : documentDepth === null ? null : documentDepth + 1;
      node.depth = depth;
      node.parentId = parentById.get(id) || null;
      node.childrenIds = children.slice();
      const defaultCollapsed = collapseDepth !== null ? depth >= collapseDepth : node.documentDepth !== null ? node.documentDepth >= 1 : !navigationKind && depth >= 3;
      node.collapsed = children.length > 0 && (collapsedIds.has(id) || (!expandedIds.has(id) && defaultCollapsed));
      for (const child of children) describe(child, depth + 1, node.documentDepth);
    }
    for (const root of roots) describe(root, 0, null);

    const visibleIds = new Set(), visibleNodes = [], visibleEdges = [];
    function collect(id) {
      const node = nodeMap.get(id);
      visibleIds.add(id); visibleNodes.push(node);
      if (!node.collapsed) for (const child of node.childrenIds) { visibleEdges.push(parentEdge.get(child)); collect(child); }
    }
    for (const root of roots) collect(root);
    const siblingGap = Math.max(8, numberOr(options.siblingGap, 20));
    const forestGap = Math.max(siblingGap, numberOr(options.forestGap, 40));
    const levelGap = Math.max(24, numberOr(options.levelGap, 62));
    const subtreeWidths = new Map(), levelHeights = [];
    for (const node of visibleNodes) levelHeights[node.depth] = Math.max(levelHeights[node.depth] || 0, node.height);
    const levelTop = [];
    for (let depth = 0; depth < levelHeights.length; depth++) levelTop[depth] = depth ? levelTop[depth - 1] + levelHeights[depth - 1] + levelGap : 0;
    function measure(id) {
      const node = nodeMap.get(id), children = node.collapsed ? [] : node.childrenIds;
      const total = children.reduce((sum, child) => sum + measure(child), 0) + Math.max(0, children.length - 1) * siblingGap;
      const width = Math.max(node.width, total); subtreeWidths.set(id, width); return width;
    }
    const totalWidth = roots.reduce((sum, root) => sum + measure(root), 0) + Math.max(0, roots.length - 1) * forestGap;
    function place(id, left) {
      const node = nodeMap.get(id), width = subtreeWidths.get(id);
      node.x = left + width / 2; node.y = levelTop[node.depth];
      const children = node.collapsed ? [] : node.childrenIds;
      const childWidth = children.reduce((sum, child) => sum + subtreeWidths.get(child), 0) + Math.max(0, children.length - 1) * siblingGap;
      let childLeft = left + (width - childWidth) / 2;
      for (const child of children) { place(child, childLeft); childLeft += subtreeWidths.get(child) + siblingGap; }
    }
    let rootLeft = -totalWidth / 2;
    for (const root of roots) { place(root, rootLeft); rootLeft += subtreeWidths.get(root) + forestGap; }
    const bounds = visibleNodes.length ? {
      minX: Math.min(...visibleNodes.map(n => n.x - n.width / 2)),
      maxX: Math.max(...visibleNodes.map(n => n.x + n.width / 2)),
      minY: 0,
      maxY: Math.max(...visibleNodes.map(n => n.y + n.height)),
    } : { minX: 0, maxX: 0, minY: 0, maxY: 0 };
    return { nodes: visibleNodes, edges: visibleEdges, roots, parentById, childrenById, allNodes, visibleIds, bounds };
  }

  function svgElement(name, attrs, text) {
    const element = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attrs || {})) element.setAttribute(key, String(value));
    if (text !== undefined) element.textContent = String(text);
    return element;
  }
  function wrapText(value, limit, maxLines) {
    const words = String(value || '').split(/\s+/), lines = [];
    let line = '';
    for (const word of words) {
      if (line && (line + ' ' + word).length > limit) { lines.push(line); line = word; }
      else line += (line ? ' ' : '') + word;
    }
    if (line) lines.push(line);
    if (lines.length > maxLines) return lines.slice(0, maxLines - 1).map(line => line.slice(0, limit)).concat(lines.slice(maxLines - 1).join(' ').slice(0, limit - 1) + '…');
    return lines.map(line => line.length > limit ? line.slice(0, limit - 1) + '…' : line);
  }
  function create(options) {
    if (!options || !options.container) throw new Error('LegalTreeGraph requires a container.');
    const container = options.container;
    const onSelect = typeof options.onSelect === 'function' ? options.onSelect : function () {};
    let model = { nodes: [], edges: [] }, tree = layout(model), selectedId = null;
    const collapsedIds = new Set(), expandedIds = new Set();
    let width = 1000, height = 680, firstLayout = true, disposed = false;
    let transform = { x: 500, y: 50, k: 1 }, gesture = null;
    const pointers = new Map();
    let nodeElements = new Map(), edgeElements = [];

    const svg = svgElement('svg', {
      class: 'legal-tree-svg', width: '100%', height: '100%', tabindex: '0', role: 'group',
      'aria-label': 'Cây văn bản pháp luật. Chọn thẻ để xem chi tiết, dùng dấu cộng hoặc trừ để mở và thu nhánh. Kéo nền và cuộn để di chuyển, thu phóng.',
    });
    svg.style.display = 'block'; svg.style.touchAction = 'none'; svg.style.userSelect = 'none'; svg.style.cursor = 'grab';
    const style = svgElement('style');
    style.textContent = `
      .legal-tree-svg .lt-connector{fill:none;stroke-linejoin:round;stroke-linecap:round;transition:stroke .15s,opacity .15s}
      .legal-tree-svg .lt-node{cursor:pointer;outline:none}
      .legal-tree-svg .lt-card{outline:none;transition:stroke .15s,stroke-width .15s,opacity .15s}
      .legal-tree-svg .lt-card:focus{stroke:#3f557d;stroke-width:3.5}
      .legal-tree-svg .lt-label{font:600 13.5px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-anchor:middle;pointer-events:all}
      .legal-tree-svg .lt-subtitle{font:11px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-anchor:middle;pointer-events:all}
      .legal-tree-svg .lt-metadata-type{font:600 10.5px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;letter-spacing:.3px;text-anchor:middle;pointer-events:all}
      .legal-tree-svg .lt-description{font:11px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-anchor:middle;pointer-events:all}
      .legal-tree-svg .lt-toggle{cursor:pointer;outline:none}
      .legal-tree-svg .lt-toggle:focus circle{stroke-width:2.5;stroke:#4e5d82}
      .legal-tree-svg .lt-toggle:hover circle{fill:#ffffff;fill-opacity:.75}
      .legal-tree-svg .lt-count{font:10px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;pointer-events:none}
      @media(prefers-reduced-motion:reduce){.legal-tree-svg *{transition:none!important}}
    `;
    const background = svgElement('rect', { width: '100%', height: '100%', fill: '#fcfcff' });
    const viewport = svgElement('g', { class: 'lt-viewport' });
    const edgeLayer = svgElement('g', { class: 'lt-connectors', 'aria-hidden': 'true' });
    const nodeLayer = svgElement('g', { class: 'lt-nodes' });
    viewport.append(edgeLayer, nodeLayer); svg.append(style, background, viewport); container.replaceChildren(svg);

    function applyTransform() { viewport.setAttribute('transform', 'translate(' + transform.x + ' ' + transform.y + ') scale(' + transform.k + ')'); }
    function screenPoint(event) {
      const rect = svg.getBoundingClientRect();
      return { x: (event.clientX - rect.left) * width / Math.max(1, rect.width), y: (event.clientY - rect.top) * height / Math.max(1, rect.height) };
    }
    function worldPoint(point) { return { x: (point.x - transform.x) / transform.k, y: (point.y - transform.y) / transform.k }; }
    function zoomAt(factor, point) {
      const world = worldPoint(point), next = Math.max(.15, Math.min(2.8, transform.k * factor));
      transform.k = next; transform.x = point.x - world.x * next; transform.y = point.y - world.y * next; applyTransform();
    }
    function fit() {
      if (!tree.nodes.length) return;
      const bounds = tree.bounds, padding = width < 600 ? 22 : 42;
      const k = Math.max(.15, Math.min(1.2, (width - padding * 2) / Math.max(220, bounds.maxX - bounds.minX), (height - padding * 2) / Math.max(180, bounds.maxY - bounds.minY)));
      transform = { k, x: width / 2 - (bounds.minX + bounds.maxX) / 2 * k, y: height / 2 - (bounds.minY + bounds.maxY) / 2 * k };
      applyTransform();
    }
    function ensureVisible(id) {
      const node = tree.nodes.find(n => n.id === id); if (!node) return;
      const pad = 34;
      const left = (node.x - node.width / 2) * transform.k + transform.x;
      const right = (node.x + node.width / 2) * transform.k + transform.x;
      const top = node.y * transform.k + transform.y;
      const bottom = (node.y + node.height) * transform.k + transform.y;
      if (right - left > width - pad * 2) transform.x = width / 2 - node.x * transform.k;
      else if (left < pad) transform.x += pad - left;
      else if (right > width - pad) transform.x -= right - (width - pad);
      if (bottom - top > height - pad * 2) transform.y = height / 2 - (node.y + node.height / 2) * transform.k;
      else if (top < pad) transform.y += pad - top;
      else if (bottom > height - pad) transform.y -= bottom - (height - pad);
      applyTransform();
    }
    function expandAncestors(id) {
      let cursor = tree.parentById.get(id), changed = false;
      const seen = new Set();
      while (cursor !== undefined && !seen.has(cursor)) {
        seen.add(cursor);
        if (!expandedIds.has(cursor) || collapsedIds.has(cursor)) changed = true;
        expandedIds.add(cursor); collapsedIds.delete(cursor); cursor = tree.parentById.get(cursor);
      }
      return changed;
    }
    function connectorPath(parent, child) {
      const ax = parent.x, ay = parent.y + parent.height, bx = child.x, by = child.y;
      if (Math.abs(ax - bx) < 1) return 'M' + ax + ',' + ay + 'V' + by;
      const middleY = (ay + by) / 2, sign = bx > ax ? 1 : -1;
      const radius = Math.min(12, Math.abs(bx - ax) / 2, Math.abs(by - ay) / 4);
      return 'M' + ax + ',' + ay + 'V' + (middleY - radius) + 'Q' + ax + ',' + middleY + ' ' + (ax + sign * radius) + ',' + middleY + 'H' + (bx - sign * radius) + 'Q' + bx + ',' + middleY + ' ' + bx + ',' + (middleY + radius) + 'V' + by;
    }
    function updateSelection() {
      const path = new Set(); let cursor = selectedId;
      while (cursor && !path.has(cursor)) { path.add(cursor); cursor = tree.parentById.get(cursor); }
      for (const [id, entry] of nodeElements) {
        const selected = id === selectedId;
        entry.card.setAttribute('aria-pressed', selected ? 'true' : 'false');
        entry.card.setAttribute('stroke', selected ? '#4b4a92' : entry.color.stroke);
        entry.card.setAttribute('stroke-width', selected ? '3' : '1.1');
        entry.halo.setAttribute('opacity', selected ? '1' : '0');
      }
      for (const entry of edgeElements) {
        const onPath = path.has(entry.edge.from) && path.has(entry.edge.to);
        entry.path.setAttribute('stroke', onPath ? '#8b82b9' : '#b6bfd0');
        entry.path.setAttribute('stroke-width', onPath ? '2.1' : '1.5');
      }
    }
    function render(anchorId) {
      const oldAnchor = anchorId && tree.nodes.find(n => n.id === anchorId);
      const anchorScreen = oldAnchor ? { x: oldAnchor.x * transform.k + transform.x, y: oldAnchor.y * transform.k + transform.y } : null;
      tree = layout(model, { collapsedIds, expandedIds });
      nodeElements = new Map(); edgeElements = [];
      edgeLayer.replaceChildren(); nodeLayer.replaceChildren();
      const visibleMap = new Map(tree.nodes.map(n => [n.id, n]));
      for (const edge of tree.edges) {
        const parent = visibleMap.get(edge.from), child = visibleMap.get(edge.to);
        if (!parent || !child) continue;
        const path = svgElement('path', { class: 'lt-connector', d: connectorPath(parent, child), stroke: '#b6bfd0', 'stroke-width': '1.5' });
        if (edge.active === false) { path.setAttribute('stroke-dasharray', '4 4'); path.setAttribute('opacity', '.55'); }
        edgeLayer.append(path); edgeElements.push({ edge, path });
      }
      for (const node of tree.nodes) {
        const color = nodeColor(node);
        const title = [node.presentation.name, node.subtitle, model.showMetadata ? node.presentation.type : '', model.showMetadata ? node.presentation.description : '', statusLabels[node.status]].filter(Boolean).join(' · ');
        const group = svgElement('g', { class: 'lt-node', transform: 'translate(' + node.x + ' ' + node.y + ')', 'data-node-id': node.id, 'data-node-kind': normalizedKind(node), role: 'group', 'aria-label': node.presentation.name });
        group.append(svgElement('title', {}, title));
        const halo = svgElement('rect', { x: -node.width / 2 - 5, y: '-5', width: node.width + 10, height: node.height + 10, rx: '16', fill: '#e9e7fb', opacity: '0', 'pointer-events': 'none' });
        const card = svgElement('rect', { class: 'lt-card', x: -node.width / 2, y: '0', width: node.width, height: node.height, rx: '12', fill: color.fill, stroke: color.stroke, 'stroke-width': '1.1', role: 'button', tabindex: '0', 'aria-label': title, 'aria-pressed': 'false' });
        if (node.status === 'future') { card.setAttribute('stroke-dasharray', '5 3'); card.setAttribute('fill-opacity', '.65'); }
        if (node.status === 'repealed') card.setAttribute('fill-opacity', '.5');
        group.append(halo, card);
        const labelLines = wrapText(node.presentation.name, Math.floor((node.width - 25) / 7), 2);
        const subtitleLines = !model.showMetadata && node.subtitle ? wrapText(node.subtitle, Math.floor((node.width - 24) / 5.7), 2) : [];
        const contentHeight = labelLines.length * 17 + (subtitleLines.length ? 5 + subtitleLines.length * 13 : 0);
        const textTop = model.showMetadata ? 25 : Math.max(20, (node.height - contentHeight) / 2 + 12 - (node.childrenIds.length ? 4 : 0));
        const label = svgElement('text', { class: 'lt-label', x: '0', y: textTop, fill: color.text });
        labelLines.forEach((line, index) => label.append(svgElement('tspan', { x: '0', dy: index ? '17' : '0' }, line)));
        group.append(label);
        if (subtitleLines.length) {
          const subtitle = svgElement('text', { class: 'lt-subtitle', x: '0', y: textTop + labelLines.length * 17 + 2, fill: color.secondary });
          subtitleLines.forEach((line, index) => subtitle.append(svgElement('tspan', { x: '0', dy: index ? '13' : '0' }, line)));
          group.append(subtitle);
        }
        if (model.showMetadata) {
          const typeY = textTop + labelLines.length * 17 + 3;
          group.append(svgElement('text', { class: 'lt-metadata-type', x: '0', y: typeY, fill: color.secondary }, wrapText(node.presentation.type, Math.floor((node.width - 26) / 5.6), 1)[0] || ''));
          if (node.presentation.description) {
            const description = svgElement('text', { class: 'lt-description', x: '0', y: typeY + 18, fill: color.secondary });
            wrapText(node.presentation.description, Math.floor((node.width - 26) / 5.7), 2).forEach((line, index) => description.append(svgElement('tspan', { x: '0', dy: index ? '13' : '0' }, line)));
            group.append(description);
          }
        }
        if (node.status === 'repealed') group.append(svgElement('path', { d: 'M' + (-node.width / 2 + 10) + ',12 h12', stroke: '#ad646f', 'stroke-width': '2', 'stroke-linecap': 'round', 'pointer-events': 'none' }));
        card.addEventListener('keydown', function (event) {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); select(node.id); onSelect(node.id); }
        });
        if (node.childrenIds.length) {
          const toggleLabel = (node.collapsed ? 'Mở' : 'Thu') + ' nhánh ' + node.label + ' (' + node.childrenIds.length + ' thành phần)';
          const toggle = svgElement('g', { class: 'lt-toggle', transform: 'translate(' + (node.width / 2 - 15) + ' ' + (node.height - 14) + ')', 'data-tree-toggle': node.id, role: 'button', tabindex: '0', 'aria-label': toggleLabel, 'aria-expanded': node.collapsed ? 'false' : 'true' });
          toggle.append(svgElement('title', {}, toggleLabel));
          const darkCard = color.text === '#ffffff';
          toggle.append(svgElement('circle', { r: '10', fill: '#ffffff', 'fill-opacity': darkCard ? '.3' : '.62', stroke: darkCard ? '#ffffff' : '#adb6d8', 'stroke-opacity': '.65', 'stroke-width': '1' }));
          toggle.append(svgElement('path', { d: node.collapsed ? 'M-4,0 H4 M0,-4 V4' : 'M-4,0 H4', fill: 'none', stroke: darkCard ? '#ffffff' : '#566186', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'pointer-events': 'none' }));
          toggle.addEventListener('keydown', function (event) { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); toggleNode(node.id); } });
          group.append(toggle);
          if (node.collapsed) group.append(svgElement('text', { class: 'lt-count', x: -node.width / 2 + 12, y: node.height - 11, fill: color.secondary }, node.childrenIds.length + ' nhánh'));
        }
        nodeLayer.append(group); nodeElements.set(node.id, { group, card, halo, color });
      }
      if (anchorScreen) {
        const anchor = tree.nodes.find(n => n.id === anchorId);
        if (anchor) { transform.x = anchorScreen.x - anchor.x * transform.k; transform.y = anchorScreen.y - anchor.y * transform.k; }
      }
      updateSelection(); applyTransform();
    }
    function toggleNode(id) {
      const node = tree.allNodes.find(n => n.id === id); if (!node || !node.childrenIds.length) return;
      if (node.collapsed) { collapsedIds.delete(id); expandedIds.add(id); }
      else { collapsedIds.add(id); expandedIds.delete(id); }
      render(id); ensureVisible(id);
    }
    function setData(next) {
      model = { nodes: Array.isArray(next && next.nodes) ? next.nodes : [], edges: Array.isArray(next && next.edges) ? next.edges : [], showMetadata: Boolean(next && next.showMetadata) };
      svg.setAttribute('data-show-metadata', model.showMetadata ? 'true' : 'false');
      selectedId = model.nodes.some(n => n && n.id === (next && next.selectedId)) ? next.selectedId : null;
      tree = layout(model, { collapsedIds, expandedIds });
      if (selectedId) expandAncestors(selectedId);
      render();
      if (firstLayout && tree.nodes.length) { fit(); firstLayout = false; }
      else if (selectedId) ensureVisible(selectedId);
    }
    function select(id) {
      selectedId = tree.allNodes.some(n => n.id === id) ? id : null;
      if (selectedId && expandAncestors(selectedId)) render(); else updateSelection();
      if (selectedId) ensureVisible(selectedId);
    }
    function focus(id) {
      if (!tree.allNodes.some(n => n.id === id)) return;
      if (expandAncestors(id)) render();
      const node = tree.nodes.find(n => n.id === id); if (!node) return;
      transform.x = width / 2 - node.x * transform.k; transform.y = height / 2 - (node.y + node.height / 2) * transform.k; applyTransform();
    }
    function expandAll() {
      for (const node of tree.allNodes) { expandedIds.add(node.id); collapsedIds.delete(node.id); }
      render(); fit();
    }
    function collapseAll() {
      collapsedIds.clear(); expandedIds.clear();
      // Keep arbitrary navigation levels visible, then fold document branches.
      const hasDocuments = tree.allNodes.some(isDocument);
      for (const node of tree.allNodes) {
        if (hasDocuments ? node.documentDepth === null : node.depth < 2) expandedIds.add(node.id);
        else if ((hasDocuments ? isDocument(node) : node.depth === 2) && node.childrenIds.length) collapsedIds.add(node.id);
      }
      if (selectedId) expandAncestors(selectedId);
      render(); fit();
    }
    function zoomBy(factor) { zoomAt(factor, { x: width / 2, y: height / 2 }); }
    function onPointerDown(event) {
      if (event.button !== undefined && event.button !== 0) return;
      const point = screenPoint(event); pointers.set(event.pointerId, point);
      if (pointers.size === 2) {
        const points = [...pointers.values()], middle = { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
        gesture = { type: 'pinch', startDistance: Math.max(1, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)), startScale: transform.k, world: worldPoint(middle), moved: true };
      } else {
        const toggle = event.target.closest('[data-tree-toggle]'), node = event.target.closest('[data-node-id]');
        gesture = { type: toggle ? 'toggle' : node ? 'node' : 'pan', id: toggle ? toggle.getAttribute('data-tree-toggle') : node ? node.getAttribute('data-node-id') : null, start: point, initialX: transform.x, initialY: transform.y, moved: false };
      }
      svg.setPointerCapture(event.pointerId); event.preventDefault();
    }
    function onPointerMove(event) {
      if (!gesture || !pointers.has(event.pointerId)) return;
      const point = screenPoint(event); pointers.set(event.pointerId, point);
      if (gesture.type === 'pinch' && pointers.size >= 2) {
        const p = [...pointers.values()], distance = Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y), middle = { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 };
        transform.k = Math.max(.15, Math.min(2.8, gesture.startScale * distance / gesture.startDistance));
        transform.x = middle.x - gesture.world.x * transform.k; transform.y = middle.y - gesture.world.y * transform.k; applyTransform(); return;
      }
      if (!gesture.start) return;
      const dx = point.x - gesture.start.x, dy = point.y - gesture.start.y;
      if (Math.hypot(dx, dy) > 4) gesture.moved = true;
      if (gesture.moved) { svg.style.cursor = 'grabbing'; transform.x = gesture.initialX + dx; transform.y = gesture.initialY + dy; applyTransform(); }
    }
    function onPointerUp(event) {
      if (!pointers.has(event.pointerId)) return;
      pointers.delete(event.pointerId); try { svg.releasePointerCapture(event.pointerId); } catch (_) {}
      if (pointers.size) return;
      const finished = gesture; gesture = null; svg.style.cursor = 'grab';
      if (!finished || finished.moved || event.type === 'pointercancel') return;
      if (finished.type === 'toggle') toggleNode(finished.id);
      else { const id = finished.type === 'node' ? finished.id : null; select(id); onSelect(id); }
    }
    function onWheel(event) { event.preventDefault(); zoomAt(Math.exp(-Math.max(-160, Math.min(160, event.deltaY)) * .0023), screenPoint(event)); }
    function onKeyDown(event) {
      if (event.key === '+' || event.key === '=') { event.preventDefault(); zoomBy(1.2); }
      else if (event.key === '-') { event.preventDefault(); zoomBy(1 / 1.2); }
      else if (event.key === '0') { event.preventDefault(); fit(); }
      else if (event.key === 'Escape') { select(null); onSelect(null); }
      else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault(); transform.x += event.key === 'ArrowLeft' ? 40 : event.key === 'ArrowRight' ? -40 : 0;
        transform.y += event.key === 'ArrowUp' ? 40 : event.key === 'ArrowDown' ? -40 : 0; applyTransform();
      }
    }
    function resize() {
      if (disposed) return;
      const rect = container.getBoundingClientRect(); if (rect.width < 1 || rect.height < 1) return;
      const oldWidth = width, oldHeight = height;
      width = Math.max(200, rect.width); height = Math.max(240, rect.height);
      svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
      if (firstLayout) { transform.x = width / 2; transform.y = 40; }
      else { transform.x += (width - oldWidth) / 2; transform.y += (height - oldHeight) / 2; }
      applyTransform(); if (selectedId) ensureVisible(selectedId);
    }
    svg.addEventListener('pointerdown', onPointerDown); svg.addEventListener('pointermove', onPointerMove);
    svg.addEventListener('pointerup', onPointerUp); svg.addEventListener('pointercancel', onPointerUp);
    svg.addEventListener('wheel', onWheel, { passive: false }); svg.addEventListener('keydown', onKeyDown);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (observer) observer.observe(container); else window.addEventListener('resize', resize);
    resize();
    function destroy() { disposed = true; if (observer) observer.disconnect(); else window.removeEventListener('resize', resize); pointers.clear(); svg.remove(); }
    return { setData, select, focus, fit, zoomBy, expandAll, collapseAll, destroy };
  }

  window.LegalTreeGraph = { create, layout };
})();
