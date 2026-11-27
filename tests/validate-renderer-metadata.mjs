import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sources = {
  force: fs.readFileSync(path.join(root, 'dist/graph.js'), 'utf8'),
  tree: fs.readFileSync(path.join(root, 'dist/tree.js'), 'utf8'),
};
let checks = 0;
const failures = [];
function check(condition, message) { checks++; if (!condition) failures.push(message); }
function overlaps(nodes) {
  return nodes.some((a, i) => nodes.slice(i + 1).some(b =>
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 && a.y < b.y + b.height && b.y < a.y + a.height));
}

// Minimal SVG DOM exercises actual public renderer APIs without a browser dependency.
class Element {
  constructor(name) { this.name = name; this.attrs = {}; this.children = []; this.style = {}; this.handlers = {}; this.parentNode = null; this._text = ''; }
  setAttribute(key, value) { this.attrs[key] = String(value); }
  getAttribute(key) { return this.attrs[key] ?? null; }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(n => n.textContent).join(''); }
  append(...children) { for (const child of children) { child.parentNode = this; this.children.push(child); } }
  replaceChildren(...children) { this.children = []; this._text = ''; this.append(...children); }
  walk() { return [this, ...this.children.flatMap(n => n.walk())]; }
  querySelector(selector) { return selector.startsWith('#') ? this.walk().find(n => n.attrs.id === selector.slice(1)) || null : null; }
  closest(selector) { const attr = selector.slice(1, -1); for (let node = this; node; node = node.parentNode) if (node.attrs[attr]) return node; return null; }
  addEventListener(type, listener) { this.handlers[type] = listener; }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(n => n !== this); }
  getBoundingClientRect() { return { left: 0, top: 0, width: 1280, height: 800 }; }
  setPointerCapture() {}
  releasePointerCapture() {}
}
const context = vm.createContext({
  window: { addEventListener() {}, removeEventListener() {} },
  document: { createElementNS: (_, name) => new Element(name) },
  ResizeObserver: class { constructor(callback) { this.callback = callback; } observe() { this.callback(); } disconnect() {} },
  requestAnimationFrame: () => 1,
  cancelAnimationFrame() {},
});
vm.runInContext(sources.force, context);
vm.runInContext(sources.tree, context);
const layout = context.window.LegalTreeGraph.layout;

const entries = [
  ['vn', 'jurisdiction', 'Việt Nam'], ['central', 'scope', 'Trung ương'], ['assembly', 'issuer', 'Quốc hội'],
  ['law-type', 'document-type', 'Luật'], ['law-a', 'document', 'Luật A'], ['part', 'part', 'Phần thứ nhất'],
  ['chapter', 'chapter', 'Chương I'], ['section', 'section', 'Mục 1'], ['subsection', 'subsection', 'Tiểu mục 1'],
  ['article', 'article', 'Điều 1'], ['clause', 'clause', 'Khoản 1'], ['point', 'point', 'Điểm a'],
  ['paragraph', 'paragraph', 'Đoạn 1'], ['appendix', 'appendix', 'Phụ lục I'], ['version', 'version', 'Phiên bản 2025'],
  ['local', 'scope', 'Địa phương'], ['province', 'issuer', 'Hội đồng nhân dân'], ['decision-type', 'documentType', 'Quyết định'],
  ['decision-a', 'document', 'Quyết định A'], ['local-article', 'article', 'Điều 1'],
];
const nodes = entries.map(([id, kind, label]) => ({
  id, kind, label, group: id.startsWith('local') || id.startsWith('decision') ? 'decision-a' : 'law-a',
  metadata: { name: 'Tên ' + label, description: 'Mô tả kiểm tra cho ' + label, type: 'Loại ' + kind },
}));
nodes.find(n => n.id === 'point').metadata.description = '<img src=x onerror=alert(1)> Nội dung phải hiển thị như văn bản.';
const edges = [];
function edge(from, to, type = 'HAS_PART', hierarchical = true) { edges.push({ id: from + ':' + to, from, to, type, hierarchical }); }
for (const pair of [['vn', 'central'], ['central', 'assembly'], ['assembly', 'law-type'], ['law-type', 'law-a'], ['vn', 'local'], ['local', 'province'], ['province', 'decision-type'], ['decision-type', 'decision-a']]) edge(...pair, 'VIEW_CONTEXT');
for (const pair of [['law-a', 'part'], ['part', 'chapter'], ['chapter', 'section'], ['section', 'subsection'], ['subsection', 'article'], ['article', 'clause'], ['clause', 'point'], ['point', 'paragraph'], ['law-a', 'appendix'], ['decision-a', 'local-article']]) edge(...pair);
edge('point', 'version', 'HAS_VERSION');
edge('decision-a', 'article', 'AMENDS', false);
const model = { nodes, edges, selectedId: null, showMetadata: false };
const original = JSON.stringify(model);
const compact = layout(model);
check(compact.visibleIds.has('law-a') && compact.visibleIds.has('decision-a'), 'Navigation expands through jurisdiction/scope/issuer/type to documents');
check(compact.visibleIds.has('part') && compact.visibleIds.has('appendix'), 'Top-level document components are initially visible');
check(!compact.visibleIds.has('chapter'), 'Descendants of a top-level part are initially folded');
check(compact.allNodes.find(n => n.id === 'law-a').documentDepth === 0, 'Document depth is independent of navigation depth');
check(compact.allNodes.find(n => n.id === 'decision-type').documentDepth === null, 'documentType is a grouping node, not a document');
const expanded = layout(model, { defaultCollapseDepth: 1000 });
const rich = layout({ ...model, showMetadata: true }, { defaultCollapseDepth: 1000 });
check(expanded.nodes.length === 20 && rich.nodes.length === 20, 'All extended structural kinds remain available');
check(!overlaps(compact.nodes) && !overlaps(expanded.nodes) && !overlaps(rich.nodes), 'Compact, expanded and metadata card geometry never overlaps');
check(rich.nodes.every(n => n.width > expanded.nodes.find(x => x.id === n.id).width && n.height > expanded.nodes.find(x => x.id === n.id).height), 'Metadata allocates additional card space');
check(rich.nodes.find(n => n.id === 'point').presentation.name === 'Tên Điểm a', 'Optional metadata name is shown when enabled');
check(expanded.nodes.find(n => n.id === 'point').presentation.name === 'Điểm a', 'Clean view keeps the original label');
check(JSON.stringify(model) === original, 'Layout does not mutate source metadata or graph records');

const schema = {
  nodes: ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ id, kind: i % 2 ? 'schemaEntity' : 'ontology-class', label: id })),
  edges: [
    { from: 'a', to: 'b', type: 'SCHEMA_CONTAINS', hierarchical: true },
    { from: 'b', to: 'c', type: 'SCHEMA_RELATION', hierarchical: false },
    { from: 'b', to: 'd', type: 'SCHEMA_RELATION' },
    { from: 'a', to: 'e', type: 'HAS_PART', hierarchical: false },
  ],
};
const schemaLayout = layout(schema);
check(schemaLayout.parentById.get('b') === 'a', 'Explicitly hierarchical schema containment can form a parent');
check(!schemaLayout.parentById.has('c') && !schemaLayout.parentById.has('d'), 'Logical schema relations never silently become tree parents');
check(!schemaLayout.parentById.has('e'), 'Explicit hierarchical:false overrides a HAS_PART type');
check(!layout({ ...schema, edges: [{ from: 'a', to: 'b', type: 'AMENDS', hierarchical: true }] }).parentById.has('b'), 'Legal amendment is never treated as structural containment');
const cycle = layout({ nodes: schema.nodes.slice(0, 3), edges: [{ from: 'a', to: 'b', type: 'HAS_PART' }, { from: 'b', to: 'c', type: 'HAS_PART' }, { from: 'c', to: 'a', type: 'HAS_PART' }] }, { defaultCollapseDepth: 1000 });
check(cycle.roots.length === 1 && cycle.nodes.length === 3, 'A malformed parent cycle is pruned without losing nodes or recursing forever');

function byClass(container, className) { return container.walk().filter(n => n.attrs.class === className); }
function graphNode(container, id) { return container.walk().find(n => n.attrs['data-node-id'] === id); }
const forceContainer = new Element('div'), force = context.window.LegalForceGraph.create({ container: forceContainer });
force.setData(model);
force.zoomBy(1.4);
const forceSvg = forceContainer.children[0];
const point = graphNode(forceContainer, 'point');
const target = point.children.find(n => n.attrs.class === 'lf-node-label');
const pointer = { pointerId: 1, button: 0, clientX: 500, clientY: 300, target, preventDefault() {} };
forceSvg.handlers.pointerdown(pointer);
forceSvg.handlers.pointermove({ ...pointer, clientX: 580, clientY: 340 });
forceSvg.handlers.pointerup({ ...pointer, clientX: 580, clientY: 340 });
const draggedPosition = graphNode(forceContainer, 'point').attrs.transform;
const viewportPosition = byClass(forceContainer, 'lf-viewport')[0].attrs.transform;
force.setData({ ...model, selectedId: 'point', showMetadata: true });
check(graphNode(forceContainer, 'point').attrs.transform === draggedPosition, 'Metadata toggle preserves a dragged force node position');
check(byClass(forceContainer, 'lf-viewport')[0].attrs.transform === viewportPosition, 'Metadata toggle preserves graph pan and zoom');
check(graphNode(forceContainer, 'point').attrs['aria-pressed'] === 'true', 'Metadata toggle preserves selected node state');
check(byClass(forceContainer, 'lf-node-label').some(n => n.textContent === 'Tên Điểm a'), 'Force metadata displays the edited name');
check(graphNode(forceContainer, 'point').children.find(n => n.attrs.class === 'lf-node-description').attrs.visibility === 'visible', 'Force description is shown on the selected node');
check(graphNode(forceContainer, 'part').children.find(n => n.attrs.class === 'lf-node-description').attrs.visibility === 'hidden', 'Unselected descriptions remain unobtrusive');
check(graphNode(forceContainer, 'point').attrs['aria-label'].includes('<img src=x'), 'Full metadata remains available as literal accessible text');
check(!forceContainer.walk().some(n => ['img', 'script', 'foreignObject'].includes(n.name)), 'Untrusted metadata cannot create executable or external elements');
force.setData(model);
check(byClass(forceContainer, 'lf-node-description').length === 0, 'Disabling metadata restores the clean graph view');

const treeContainer = new Element('div'), tree = context.window.LegalTreeGraph.create({ container: treeContainer });
tree.setData(model); tree.select('point'); tree.zoomBy(1.2);
const treeScale = () => /scale\(([^)]+)\)/.exec(byClass(treeContainer, 'lt-viewport')[0].attrs.transform)[1];
const beforeScale = treeScale();
tree.setData({ ...model, selectedId: 'point', showMetadata: true });
check(Boolean(graphNode(treeContainer, 'point')), 'Tree metadata preserves the opened ancestor path to the selection');
check(treeScale() === beforeScale, 'Tree metadata preserves zoom level');
check(byClass(treeContainer, 'lt-description').length > 0, 'Tree rich cards contain safe descriptions');
tree.select(null); tree.collapseAll();
const collapsedIds = treeContainer.walk().filter(n => n.attrs['data-node-id']).map(n => n.attrs['data-node-id']);
tree.setData(model);
check(JSON.stringify(treeContainer.walk().filter(n => n.attrs['data-node-id']).map(n => n.attrs['data-node-id'])) === JSON.stringify(collapsedIds), 'Metadata toggle preserves folded document branches');
check(collapsedIds.includes('law-a') && !collapsedIds.includes('part'), 'Compact overview folds documents after arbitrary navigation levels');
tree.focus('paragraph');
check(Boolean(graphNode(treeContainer, 'paragraph')), 'Focusing a deep paragraph reveals every hidden ancestor');
check(!treeContainer.walk().some(n => Object.values(n.attrs).some(v => /NaN|Infinity/.test(v))), 'Extended tree geometry remains finite');
force.destroy(); tree.destroy();
check(forceContainer.children.length === 0 && treeContainer.children.length === 0, 'Both renderers clean up their SVGs');

console.log(JSON.stringify({ checks, failed: failures.length, failures }, null, 2));
process.exitCode = failures.length ? 1 : 0;
