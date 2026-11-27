import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appSource = fs.readFileSync(path.join(root, 'dist/app.js'), 'utf8');
const treeSource = fs.readFileSync(path.join(root, 'dist/tree.js'), 'utf8');
const dataset = JSON.parse(fs.readFileSync(path.join(root, 'dist/data.json'), 'utf8'));
const marker = "  $('graph-search').addEventListener";
const cut = appSource.indexOf(marker);
if (cut < 0) throw new Error('Cannot isolate the real app graph model');
const modelAPI=createRequire(import.meta.url)(path.join(root,'dist/kg-model.js'));
const context = vm.createContext({ window: {LegalKGModel:modelAPI}, URL, location: { href: 'https://example.test/mvp/' } });
vm.runInContext(appSource.slice(0, cut) + `
  globalThis.appTest = {
    graphModel,
    load(value) { data=validate(value); rebuildMaps(); },
    showVersions(value) { state.showVersions=value; },
    getDataset() { return JSON.stringify(data); }
  };
})();`, context, { timeout: 2000 });
vm.runInContext(treeSource, context, { timeout: 2000 });
const app = context.appTest;
const layout = context.window.LegalTreeGraph.layout;
app.load(dataset);
const originalDataset = app.getDataset();
const model = app.graphModel();
const originalModel = JSON.stringify(model);
const failures = [];
let checks = 0;
function check(condition, message) { checks += 1; if (!condition) failures.push(message); }
function noOverlap(nodes) {
  return nodes.every((a, i) => nodes.slice(i + 1).every(b =>
    Math.abs(a.x - b.x) >= (a.width + b.width) / 2 ||
    a.y + a.height <= b.y || b.y + b.height <= a.y));
}
const collapsed = layout(model);
const initialCount=model.nodes.filter(n=>n.virtual).length+dataset.documents.length+dataset.provisions.filter(p=>!p.parentId).length;
check(collapsed.nodes.length === initialCount && collapsed.edges.length === initialCount-1, 'Initial hierarchy opens all navigation groups and documents, collapsing deeper components');
check(collapsed.roots.length === 1 && collapsed.roots[0] === model.rootId, 'Vietnamese legal system is the single display root');
check(collapsed.allNodes.length === model.nodes.length, 'Collapsed descendants remain in the layout model');
check(collapsed.edges.every(edge => ['VIEW_CONTEXT', 'HAS_PART', 'HAS_VERSION'].includes(edge.type)), 'Only structural edges become tree connectors');
check(model.edges.filter(edge => ['AMENDS', 'REPEALS', 'CONSOLIDATES', 'INCORPORATES_AMENDMENT_FROM'].includes(edge.type)).every(edge => collapsed.parentById.get(edge.to) !== edge.from), 'Legal cross-relations never become parent-child relations');
check(dataset.provisions.every(p => collapsed.parentById.get(p.id) === (p.parentId || p.documentId)), 'Every provision retains its structural document or provision parent');
check(dataset.documents.every(doc => model.nodes.find(item=>item.id===collapsed.parentById.get(doc.id))?.kind==='document-type'), 'Documents remain under their open document-type navigation group');
const baseLaw = dataset.dataset.defaultDocumentId;
const expectedChildren = dataset.provisions.filter(p => p.documentId === baseLaw && !p.parentId).map(p => p.id);
check(JSON.stringify(collapsed.childrenById.get(baseLaw)) === JSON.stringify(expectedChildren), 'Article siblings preserve source order: 3, 41, 42, 52, 53');
check(noOverlap(collapsed.nodes), 'Collapsed card rectangles do not overlap');
const target = dataset.dataset.defaultProvisionId;
check(!collapsed.visibleIds.has(target), 'Deep selected provision starts inside a collapsed article');
const ancestors = [];
for (let id = collapsed.parentById.get(target); id; id = collapsed.parentById.get(id)) ancestors.push(id);
const revealed = layout(model, { expandedIds: ancestors });
check(revealed.visibleIds.has(target), 'Expanding ancestor path reveals the selected deep provision');
check(!revealed.visibleIds.has('vn:law:20-2023-qh15:art52:cl1'), 'Expanding a selection keeps unrelated branches collapsed');
check(noOverlap(revealed.nodes), 'Expanded selection path has no overlapping cards');
const full = layout(model, { defaultCollapseDepth: 1000 });
check(full.nodes.length === model.nodes.length && full.edges.length === model.nodes.length-1, 'Full hierarchy retains every model node with one structural parent');
check(noOverlap(full.nodes), 'Full hierarchy card rectangles do not overlap');
app.showVersions(true);
const versionModel = app.graphModel();
const versionTree = layout(versionModel, { defaultCollapseDepth: 1000 });
check(versionTree.nodes.length === versionModel.nodes.length && versionTree.edges.length === versionModel.nodes.length-1, 'Expanded version hierarchy retains every historical version');
check(dataset.versions.every(v => versionTree.parentById.get(v.id) === v.provisionId), 'Every version remains a child of its exact provision');
check(noOverlap(versionTree.nodes), 'Expanded version hierarchy card rectangles do not overlap');
check(JSON.stringify(model) === originalModel && app.getDataset() === originalDataset, 'Tree layout and version toggle do not mutate graph input or exported normalized data');
check(!/innerHTML|outerHTML|insertAdjacentHTML|\beval\s*\(|new Function\s*\(/.test(treeSource), 'Tree renderer introduces no executable HTML or evaluation sinks');
console.log(JSON.stringify({ checks, failed: failures.length, failures }, null, 2));
process.exitCode = failures.length ? 1 : 0;
