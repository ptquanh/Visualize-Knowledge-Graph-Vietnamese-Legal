"""Build the curated, source-backed MVP dataset. No source-law text is invented."""
from pathlib import Path
from datetime import datetime, timezone
import hashlib
import json

ROOT = Path(__file__).resolve().parents[1]
seed = json.loads((ROOT / 'research/vbpl-seed-evidence.json').read_text())
captured = datetime.now(timezone.utc).isoformat(timespec='seconds')
doc20 = 'vn:law:20-2023-qh15'
doc60 = 'vn:law:60-2024-qh15'
doc42 = 'vn:consolidation:42-vbhn-vpqh-2025'
document_map = {d['id']: d for d in seed['documents']}
document_for_source = {sid: d['id'] for d in seed['documents'] for sid in d['source_ids']}

data = {
    'schemaVersion': '1.0',
    'dataset': {
        'id': 'vbpl-electronic-transactions-mvp-2026-11-27',
        'name': 'Giao dịch điện tử và Luật Dữ liệu',
        'description': 'Bộ dữ liệu thật, chọn lọc từ VBPL và bản chính trên Cổng Thông tin Chính phủ.',
        'retrievedAt': captured,
        'defaultAsOf': '2025-07-01',
        'defaultDocumentId': doc20,
        'defaultProvisionId': doc20 + ':art42:cl4:pta',
        'coverageNote': '3 văn bản; 15 thành phần chọn lọc; các thay đổi tại mốc 01/07/2025. Nội dung đọc là tóm tắt chuẩn hóa, bản PDF gốc được lưu để đối chiếu. Chưa rà soát đầy đủ các thay đổi về sau.',
        'contentPolicy': 'Tóm tắt chuẩn hóa có nhãn riêng; nội dung gốc nằm trong tệp PDF chính thức. Không tự kết luận hiệu lực hiện tại của toàn bộ hệ thống pháp luật.',
        'temporalPolicy': 'Khoảng [validFrom, validTo). Không có ngày kết thúc nghĩa là chưa xác lập mốc sau trong bộ dữ liệu; ngày xác thực bản hợp nhất không phải ngày có hiệu lực mới.',
    },
    'documents': [], 'provisions': [], 'versions': [], 'relations': [],
    'effects': [], 'sources': [], 'evidence': [], 'assertions': [],
}

source_notes = {
    'src-20-vbpl-pdf': 'Liên kết bản gốc VBPL; tải trực tiếp trong phiên làm việc trả HTTP 403. Đã đối chiếu bản Công báo chính thức được lưu cùng MVP.',
    'src-20-vbpl-fulltext': 'Thông tin quan sát qua chỉ mục trang chính thức; không coi trạng thái trong chỉ mục là kết luận cập nhật đầy đủ.',
    'src-20-gov-metadata': 'Hồ sơ chính thức dùng đối chiếu tên, số hiệu và ngày ban hành.',
    'src-20-gov-pdf': 'Đã tải bản PDF Công báo chính thức, 30 trang; giữ nguyên byte tệp và mã SHA-256.',
    'src-60-vbpl-metadata': 'Metadata nguồn chính thức; một số phản hồi có thể là bản đã được lập chỉ mục.',
    'src-60-vbpl-fulltext': 'Trang toàn văn chính thức được dùng đối chiếu Điều 44 và Điều 45.',
    'src-60-gov-metadata': 'Hồ sơ chính thức dùng đối chiếu ngày ban hành và hiệu lực.',
    'src-60-gov-pdf': 'Đã tải bản PDF Công báo chính thức, 23 trang; trang 23 chứa căn cứ sửa đổi, bãi bỏ và ngày hiệu lực.',
    'src-42-vbpl-metadata': 'Hồ sơ bản hợp nhất và danh sách các văn bản được hợp nhất. Chưa nạp nội dung điều khoản từ bản hợp nhất.',
    'src-42-congbao-metadata': 'Hồ sơ Công báo; giá trị hiệu lực 01/01/1900 trên nguồn được loại khỏi dữ liệu chuẩn hóa. Dùng ngày xác thực 27/02/2025.',
}
for source in seed['sources']:
    sid = source['id']
    filename = {'src-20-gov-pdf': '20-2023-qh15.pdf', 'src-60-gov-pdf': '60-2024-qh15.pdf'}.get(sid)
    local = ROOT / 'dist/source-files' / filename if filename else None
    source_doc = document_map[document_for_source[sid]]
    data['sources'].append({
        'id': sid, 'documentId': source_doc['id'],
        'title': source_doc['number'] + ' · ' + source['publisher'],
        'url': source['url'], 'format': 'PDF' if source['kind'] == 'official_pdf' else 'HTML',
        'publisher': source['publisher'], 'retrievedAt': captured,
        'localUrl': 'source-files/' + filename if filename else None,
        'sha256': hashlib.sha256(local.read_bytes()).hexdigest() if local else None,
        'pageCount': source.get('page_count'),
        'verification': 'downloaded_primary_pdf' if local else 'official_metadata_or_index',
        'notes': source_notes[sid],
    })

for d in seed['documents']:
    summary = {
        doc20: 'Luật gốc; MVP chọn các điều khoản về dữ liệu và hiệu lực để xem các thay đổi do Luật Dữ liệu quy định.',
        doc60: 'Nguồn căn cứ sửa đổi, bãi bỏ một số quy định của Luật Giao dịch điện tử từ 01/07/2025.',
        doc42: 'Bản hợp nhất liên kết Luật Giao dịch điện tử và nội dung sửa đổi từ Luật Dữ liệu. Đã nạp hồ sơ và quan hệ hợp nhất; chưa nạp toàn văn bản hợp nhất.',
    }[d['id']]
    data['documents'].append({
        'id': d['id'], 'number': d['number'], 'title': d.get('display_title', d['title']),
        'type': d['type'], 'issuer': d['issuer'], 'level': 'Trung ương',
        'issuedDate': d.get('issued_on'), 'effectiveDate': d.get('effective_from'),
        'authenticatedDate': d.get('authenticated_on'),
        'sourceIds': d['source_ids'], 'summary': summary,
        'sourceItemId': d['vbpl_item_id'], 'currentStatusVerified': False,
        'statusNote': 'Theo các mốc và quan hệ đã nạp; chưa đối chiếu đầy đủ các thay đổi về sau.',
    })

for n, p in enumerate(seed['provisions']):
    parent = p['parent_id'] if p['parent_id'] not in document_map else None
    title = p['label'] if p['label'] != p['locator'] else ''
    data['provisions'].append({
        'id': p['id'], 'documentId': p['document_id'], 'parentId': parent,
        'kind': p['kind'], 'label': p['locator'], 'title': title, 'order': n,
        'summary': p['summary'], 'sourceIds': [p['source_id']],
        'pdfPage': p['pdf_pages'][0], 'pdfPages': p['pdf_pages'],
        'sourceLocator': p['locator'], 'validFrom': p.get('valid_from'),
        'validTo': p.get('valid_to'), 'endReason': p.get('end_reason'),
    })
    eid = 'evidence-source-' + str(n + 1)
    data['evidence'].append({
        'id': eid, 'sourceId': p['source_id'],
        'locator': p['locator'] + ' · trang PDF ' + ', '.join(map(str, p['pdf_pages'])),
        'pdfPage': p['pdf_pages'][0], 'quote': '', 'summary': p['summary'],
        'verifiedAt': captured, 'verification': 'verified_primary_document',
    })
    data['relations'].append({
        'id': 'has-part-' + str(n + 1), 'from': parent or p['document_id'], 'to': p['id'],
        'type': 'HAS_PART', 'label': 'Có thành phần', 'effectiveDate': None,
        'evidenceIds': [eid], 'note': 'Cấu trúc của phần nội dung đã chọn từ bản nguồn.',
    })
    if not p.get('version_ids'):
        data['versions'].append({
            'id': 'version-' + str(n + 1) + '-source', 'provisionId': p['id'],
            'text': p['summary'], 'summary': p['summary'], 'contentKind': 'normalized_summary',
            'validFrom': p.get('valid_from') or document_map[p['document_id']].get('effective_from'),
            'validTo': p.get('valid_to'),
            'endState': 'known_repeal' if p.get('end_reason') == 'repealed' else 'no_later_endpoint_verified',
            'sourceIds': [p['source_id']], 'evidenceIds': [eid], 'origin': 'curated_source_summary',
            'pdfPage': p['pdf_pages'][0], 'verification': 'verified_primary_document',
        })

effect_labels = {'AMENDS': 'Sửa đổi', 'REPEALS': 'Bãi bỏ', 'CONSOLIDATES': 'Hợp nhất', 'INCORPORATES_AMENDMENT_FROM': 'Hợp nhất sửa đổi từ'}
for e in seed['evidence']:
    data['evidence'].append({
        'id': e['id'], 'sourceId': e['source_id'], 'locator': e['locator'],
        'pdfPage': e.get('pdf_pages', [None])[0], 'quote': '',
        'summary': {
            'ev-amend-42-4-a': 'Điểm a khoản 2 Điều 44 sửa điểm a khoản 4 Điều 42; Điều 45 quy định mốc 01/07/2025.',
            'ev-repeal-3-8': 'Điểm b khoản 2 Điều 44 bãi bỏ khoản 8 Điều 3; mốc hiệu lực 01/07/2025.',
            'ev-repeal-41': 'Điểm b khoản 2 Điều 44 bãi bỏ toàn bộ Điều 41; mốc hiệu lực 01/07/2025.',
            'ev-consolidates-base': 'Hồ sơ VBPL liệt kê Luật 20/2023/QH15 là văn bản được hợp nhất.',
            'ev-consolidates-amendment': 'Hồ sơ VBPL liệt kê nội dung sửa đổi từ Luật 60/2024/QH15; ngày xác thực không làm sớm hơn ngày hiệu lực của sửa đổi.',
        }[e['id']],
        'verifiedAt': captured, 'verification': e['confidence'],
    })
    data['relations'].append({
        'id': 'relation-' + e['id'], 'from': e['subject'], 'to': e['object'],
        'type': e['predicate'], 'label': effect_labels[e['predicate']],
        'effectiveDate': e.get('effective_on'), 'authenticatedDate': e.get('asserted_on'),
        'evidenceIds': [e['id']],
        'note': 'Ngày xác thực bản hợp nhất không tạo mốc hiệu lực mới.' if e.get('asserted_on') else 'Mốc thay đổi theo Điều 45 Luật Dữ liệu; chưa rà soát toàn bộ thay đổi tiếp theo.',
    })
    if e['predicate'] in ('AMENDS', 'REPEALS'):
        data['effects'].append({
            'id': 'effect-' + e['id'], 'type': e['predicate'], 'label': effect_labels[e['predicate']],
            'sourceDocumentId': doc60, 'sourceProvisionId': e['subject'],
            'targetDocumentId': doc20, 'targetProvisionId': e['object'],
            'effectiveDate': e['effective_on'], 'evidenceIds': [e['id']],
            'note': 'Căn cứ trực tiếp tại Điều 44 khoản 2 và Điều 45 Luật Dữ liệu.',
        })
    data['assertions'].append({
        'id': 'assertion-' + e['id'], 'subjectId': e['subject'], 'predicate': e['predicate'],
        'objectId': e['object'], 'value': None, 'sourceIds': [e['source_id']],
        'evidenceIds': [e['id']], 'recordedAt': captured,
        'validFrom': e.get('effective_on'), 'validTo': None, 'verification': e['confidence'],
    })

for v in seed['versions']:
    data['versions'].append({
        'id': v['id'], 'provisionId': v['provision_id'], 'text': v['summary'], 'summary': v['summary'],
        'contentKind': 'normalized_summary', 'validFrom': v['valid_from'], 'validTo': v['valid_to'],
        'endState': 'known_amendment' if v['valid_to'] else 'no_later_endpoint_verified',
        'sourceIds': [v['source_id']],
        'evidenceIds': ['ev-amend-42-4-a'] if v.get('change_evidence_id') else ['evidence-source-6'],
        'origin': 'curated_source_summary', 'pdfPage': 23, 'verification': 'verified_primary_document',
    })

for v in data['versions']:
    data['relations'].append({
        'id': 'has-version-' + v['id'], 'from': v['provisionId'], 'to': v['id'],
        'type': 'HAS_VERSION', 'label': 'Có phiên bản', 'effectiveDate': v['validFrom'],
        'evidenceIds': v['evidenceIds'], 'note': 'Phiên bản tóm tắt chuẩn hóa có liên kết tới bản nguồn.',
    })

serialized = json.dumps(data, ensure_ascii=False, indent=2)
(ROOT / 'dist/data.json').write_text(serialized + '\n')
(ROOT / 'dist/data.js').write_text('window.LEGAL_DATA = ' + serialized.replace('</', '<\\/') + ';\n')
print(json.dumps({k: len(data[k]) for k in ['documents', 'provisions', 'versions', 'relations', 'effects', 'sources', 'evidence', 'assertions']}, ensure_ascii=False))
