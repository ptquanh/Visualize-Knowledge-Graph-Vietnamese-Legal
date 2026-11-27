# Mô hình dữ liệu KG pháp luật

`dist/kg-model.js` cung cấp mô hình thuần JavaScript dùng chung cho giao diện, bài thực hành và bước chuẩn bị tập dữ liệu. Mô hình không phụ thuộc trình duyệt, thư viện graph hoặc một tập loại văn bản cố định. Trình duyệt dùng `window.LegalKGModel`; Node.js dùng `require('./dist/kg-model.js')`.

Mô hình này là **thiết kế dữ liệu của dự án**, không phải một danh mục pháp lý có tính đầy đủ. Bộ nguồn đi kèm vẫn là tập chọn lọc được mô tả trong `dataset.coverageNote`. Việc hỗ trợ thêm loại thực thể không có nghĩa là đã thu thập các văn bản thuộc loại đó.

## 1. Tách dữ liệu nguồn và góc nhìn điều hướng

Góc nhìn mặc định đi theo đường dẫn:

**Pháp luật Việt Nam → Phạm vi → Cơ quan ban hành → Loại văn bản → Văn bản → Thành phần → Phiên bản tùy chọn.**

Các nút Pháp luật Việt Nam, phạm vi, cơ quan và loại văn bản trong góc nhìn này là **nhóm điều hướng được tạo khi hiển thị**. Chúng có `virtual: true` và `projectionOnly: true`. Cạnh `VIEW_CONTEXT` cũng có các cờ này. Chúng không được thêm vào các mảng nguồn, không phải khẳng định về thứ bậc hoặc hiệu lực pháp luật và không được xuất thành quan hệ pháp lý chỉ vì xuất hiện trên cây.

Phạm vi được đọc từ `scope`, rồi `level`, rồi `jurisdiction.scope` hoặc `jurisdiction`. Các nhãn quen thuộc như `central`/`Trung ương`, `local`/`Địa phương`, `international`/`Quốc tế` được gom về cùng nhóm hiển thị. Nhãn khác vẫn được giữ. Trường trống đi vào nhóm chưa xác định; hệ thống không suy ra phạm vi từ số hiệu, namespace hoặc loại văn bản.

`issuer` có thể là chuỗi hoặc đối tượng `{id, name}`. `issuers` có thể là danh sách đồng ban hành. `documentType` hoặc `type` xác định nhóm loại văn bản. Các nhóm không dùng một thứ tự xếp hạng pháp lý cố định.

Nút gốc Việt Nam là phạm vi làm việc của ứng dụng, không tự khẳng định mọi bản ghi đã có đủ thông tin về thẩm quyền hoặc phạm vi áp dụng. Văn bản thiếu dữ liệu vẫn có thể xuất hiện trong nhóm chưa xác định để tiếp tục rà soát.

## 2. Cấu trúc và khả năng tương thích

Mô hình giữ tám mảng hiện có:

| Mảng | Vai trò | Liên kết chính |
| --- | --- | --- |
| `documents` | Định danh logic và thuộc tính nguồn của văn bản | `sourceIds`, `evidenceIds` |
| `provisions` | Thành phần với cây cha/con linh hoạt | `documentId`, `parentId`, `kind` |
| `versions` | Nội dung hoặc tóm tắt tại các khoảng thời gian | `entityId`; hỗ trợ `provisionId` cũ |
| `relations` | Quan hệ có kiểu giữa các bản ghi | `from`, `to`, `type` |
| `effects` | Tác động có nguồn và mốc thời gian | Các ID nguồn/đích, `effectiveDate` |
| `sources` | Tài liệu, tệp hoặc snapshot nguồn | `url`, `retrievedAt`, `sha256` |
| `evidence` | Vị trí và nội dung dẫn chứng trong nguồn | `sourceId`, `locator` |
| `assertions` | Phát biểu có thể kiểm tra và truy xuất căn cứ | `subjectId`, `predicate`, `objectId`/`value` |

`normalizeDataset()` chấp nhận `schemaVersion` thuộc 1.x hoặc 2.x. `schemaVersion: "1.0"` được giữ nguyên khi nạp dữ liệu hiện tại. `modelVersion: "2.0"` mô tả khả năng của bộ chuẩn hóa, không tự nâng phiên bản nguồn. Mảng tùy chọn vắng mặt trở thành `[]`. Các trường mở rộng không bị xóa.

ID là chuỗi định danh **opaque**: không cần tiền tố `vn:`, không giải nghĩa tên loại hoặc cơ quan từ cấu trúc ID. ID phải duy nhất giữa tám mảng, kể cả nguồn và bằng chứng. Tham chiếu hỏng, cây có vòng lặp, cha thuộc văn bản khác và khoảng thời gian đảo ngược bị từ chối.

## 3. Siêu dữ liệu có thể biên tập

Mỗi bản ghi có thể có đối tượng sau:

```json
{
  "metadata": {
    "name": "Nhãn dùng trong bài thực hành",
    "description": "Mô tả do người biên tập viết",
    "type": "Loại mô tả có thể mở rộng",
    "aliases": ["Tên gọi khác"],
    "tags": ["nhóm-nghiên-cứu"],
    "reviewStatus": "draft"
  }
}
```

Các giá trị mặc định lấy từ tên/nhãn và phần tóm tắt sẵn có, sau đó được lưu riêng. Sửa `metadata.name` không ghi đè `title`, `number`, `text`, `quote` hoặc tệp gốc. `metadata.description` không tự trở thành nguyên văn pháp luật. `metadata.type` là một nhãn mô tả; loại quan hệ có tác dụng trong graph vẫn là trường `relation.type`.

`reviewStatus` mặc định là `unknown` khi chưa được khai báo. Có thể dùng `unreviewed` cho dữ liệu trích xuất chưa rà soát, `draft`, `reviewed`, `needs_review` hoặc danh mục của nhóm nghiên cứu. Giá trị `unreviewed` đã được công cụ trích xuất khai báo được giữ nguyên. Một nguồn đã được đối chiếu không tự xác thực mọi nhãn do người dùng sửa. Các trạng thái nguồn như `verification` được giữ riêng.

## 4. Thành phần và phiên bản

`provisions.kind` là danh mục mở. Các nhãn hiển thị sẵn gồm `part`, `chapter`, `section`, `subsection`, `article`, `clause`, `point`, `paragraph`, `appendix`, `table` và `preamble`. Loại khác như `research:formula` được giữ nguyên. Không bắt buộc mọi văn bản phải có đủ tất cả cấp, cũng không ép thành phần lạ thành Điều.

`parentId: null` đặt thành phần ngay dưới văn bản. Nếu có cha thì cha phải là một thành phần trong cùng văn bản. Trật tự có thể được khai báo bằng `order`; điều hướng và hiển thị không tạo một số thứ tự pháp lý mới.

Chủ thể của phiên bản được xác định bằng `entityId`. Để tương thích, nếu chưa có `entityId`, bộ chuẩn hóa dùng `provisionId`, rồi `documentId`. Phiên bản có thể thuộc một thành phần hoặc toàn văn bản. Không tạo ra thành phần giả để chứa phiên bản toàn văn.

`contentKind` cần cho biết nội dung là đoạn trích, toàn văn, văn bản đã trích xuất, tóm tắt chuẩn hóa hoặc loại do dự án quy định. Bộ chuẩn hóa không coi một `summary` là `official_excerpt`. Một tập dữ liệu nghiên cứu cần quy tắc riêng để chấp nhận từng loại nội dung.

Khi `HAS_PART` hoặc `HAS_VERSION` trùng với trường cha/chủ thể, cạnh nguồn được dùng cho cây. Nếu thiếu cạnh nhưng đã có trường cha, góc nhìn tạo cạnh dẫn xuất và đánh dấu `virtual`/`projectionOnly`. Nếu cạnh nguồn mâu thuẫn với trường cha, cạnh vẫn có thể xuất hiện như một liên kết có `hierarchical: false` kèm cảnh báo; nó không âm thầm thay đổi cây.

## 5. Hai chiều thời gian và giá trị chưa biết

| Trường | Ý nghĩa trong mô hình |
| --- | --- |
| `validFrom` | Ngày bắt đầu khoảng pháp lý mà bản ghi khẳng định |
| `validTo` | Ngày kết thúc, không bao gồm ngày này |
| `recordedFrom` | Thời điểm bản ghi bắt đầu được ghi nhận trong tập dữ liệu |
| `recordedTo` | Thời điểm lần ghi nhận kết thúc, không bao gồm thời điểm này |

Cả hai chiều dùng khoảng **[bắt đầu, kết thúc)** khi biết đủ các mốc. Ngày pháp lý dùng `YYYY-MM-DD`; thời gian ghi nhận dùng ISO 8601 có múi giờ, hoặc ngày khi độ chính xác nguồn chỉ đến ngày.

`null` luôn có nghĩa **chưa biết/chưa được cung cấp**, không tự trở thành âm vô cực, dương vô cực, “vĩnh viễn” hoặc “đang có hiệu lực”. Có thể đặt thêm các trường như `endState`, `coverageThrough` hoặc ghi chú nguồn để mô tả giới hạn của khẳng định.

Tương thích với dữ liệu cũ:

- `effectiveDate` là bí danh cho `validFrom` của văn bản, quan hệ và tác động khi chưa khai báo trường mới.
- `recordedAt` là bí danh cho `recordedFrom` khi được khai báo trực tiếp trên bản ghi.
- Giá trị `validFrom: null` đã khai báo không bị thay bằng một trường khác.
- Ngày ban hành, ngày xác thực, thời điểm tải nguồn và ngày chạy chuẩn hóa không tự trở thành hiệu lực hay thời gian ghi nhận của từng thực thể.
- Ngày của văn bản không tự truyền xuống mọi điều, khoản hoặc phiên bản.

Tùy chọn `now` của `normalizeDataset()` chỉ ghi sự kiện xử lý vào `normalization.normalizedAt`. Nó không lấp các khoảng thời gian chưa biết.

`versionsAt()` trả về **danh sách ứng viên** đáp ứng mốc đã biết, không ép về một phiên bản duy nhất khi dữ liệu có các khẳng định chồng lấn. Với `recordedAt`, bản ghi nằm ngoài khoảng ghi nhận đã biết bị loại khỏi danh sách ứng viên; bản ghi thiếu thời gian ghi nhận vẫn mang sự không chắc chắn. Người sử dụng cần xét bằng chứng, độ bao phủ và xung đột trước khi coi một ứng viên là nội dung áp dụng.

`buildProjection()` giữ lịch sử trong graph. `date` và `recordedAt` dùng để đánh dấu trạng thái, không biến toàn bộ graph thành kết quả truy vấn pháp lý chỉ chứa văn bản đang áp dụng. Quan hệ tương lai vẫn có thể thấy bằng nét đứt. Có thể tắt chúng bằng `showInactiveRelations: false`. `temporal.validMatch` và `temporal.recordedMatch` có ba giá trị `true`, `false`, `null`; giá trị `null` không phải `true`.

## 6. Nguồn gốc, khẳng định và ID lâu dài

`sourceIds`/`evidenceIds` và đối tượng `provenance` được giữ cùng bản ghi. `metadataFor()` có thể đi từ bằng chứng đến nguồn để hỗ trợ kiểm tra; việc truy xuất này không tạo ra một bằng chứng mới. Nguồn nên lưu URL chính thức, bản chụp hoặc tệp đã thu thập, thời gian thu thập, checksum và định vị trang/điều/khoản.

Khuyến nghị khi phát triển thành tập dữ liệu lớn:

- **Document ID** định danh văn bản logic và giữ ổn định qua những lần tải, OCR hoặc sửa nhãn. Không dùng tiêu đề có thể sửa làm khóa.
- **Provision ID** gắn với đường dẫn cấu trúc trong văn bản và có quy tắc xử lý khi đánh số lại. Lưu quan hệ đối chiếu thay vì ghi đè lịch sử.
- **Snapshot ID** định danh lần chụp nguồn. Lưu hash của đúng byte nguồn cùng URL và thời gian thu thập; cùng một văn bản có thể có nhiều snapshot.
- **Version ID** định danh phiên bản nội dung/khẳng định. Có thể dùng hash nội dung kèm chủ thể, nguồn và quy tắc chuẩn hóa đã công bố. Không dùng hash của cả đối tượng chứa nhãn biên tập có thể thay đổi làm định danh văn bản logic.
- **Assertion ID** định danh phát biểu và lần ghi nhận của nó. Khi sửa một kết luận, đóng khoảng ghi nhận cũ nếu đã biết rồi tạo bản ghi kế tiếp, thay vì xóa căn cứ lịch sử.

Đây là hướng thiết kế đề xuất. Bộ dữ liệu hiện tại không được tuyên bố đã có đầy đủ mọi snapshot, phiên bản hay thời gian ghi nhận.

## 7. API tích hợp

```js
const data = LegalKGModel.normalizeDataset(candidate);
const view = LegalKGModel.buildProjection(data, {
  date: '2025-07-01',
  documentId: null,
  selectedId: null,
  showComponents: true,
  showVersions: false,
  showMetadata: true,
  maxNodes: 250,
  provisionKinds: new Set(['part', 'chapter', 'section', 'subsection', 'article', 'appendix']),
  relationTypes: new Set(['AMENDS', 'REPEALS', 'CONSOLIDATES'])
});
const detail = LegalKGModel.metadataFor(view.rootId, data);
const schemaView = LegalKGModel.ontologyProjection({ showMetadata: true });
```

`buildProjection()` trả về:

- `nodes`, `edges`, `rootId`, `selectedId`, `selectedPath`: mô hình dùng cho graph và cây.
- `totalNodes`: tổng nút sau bộ lọc và tùy chọn, trước giới hạn hiển thị.
- `counts.full`: số bản ghi của toàn bộ tám mảng nguồn.
- `counts.filtered`: số văn bản, thành phần, phiên bản, quan hệ ngữ nghĩa và nút/cạnh đáp ứng cấu hình góc nhìn.
- `counts.shown`: số đang thực sự được đưa cho bộ vẽ.
- `counts.filtered.provisionMatches` và `contextProvisions`: thành phần khớp loại được chọn và thành phần thêm vào để giữ đường dẫn.
- `counts.filteredOut`: số văn bản, thành phần, phiên bản nằm ngoài góc nhìn hiện tại.
- `counts.omittedNodes`, `truncated`, `warnings`: số bị lược và tình huống cần giải thích.
- `counts.budgetExceeded`: đường dẫn bắt buộc của nút chọn dài hơn `maxNodes`.

Giới hạn nút không lấy một lát cắt rồi bỏ cha. Mỗi đường dẫn được thêm nguyên vẹn. Nút đang chọn và tất cả tổ tiên của nó luôn được ưu tiên; khi đường dẫn này dài hơn giới hạn mềm, ứng dụng nhận cờ và cảnh báo để báo cho người dùng. Phần ngân sách còn lại ưu tiên nút thực ở cấp nông trước chi tiết cấp sâu, giúp các chương cuối không bị bỏ chỉ vì nhiều khoản đầu văn bản được nhập trước. Tìm kiếm có thể chọn một thành phần ở cuối tập dữ liệu mà vẫn giữ được văn bản, nhóm và cha của nó.

`provisionKinds` là danh sách hoặc `Set` loại thành phần cần xem. Bỏ tùy chọn này để giữ toàn bộ loại; danh sách rỗng có nghĩa là không chọn loại nào. Bộ lọc luôn thêm tổ tiên và đường dẫn nút đang chọn; các thành phần thêm để giữ ngữ cảnh có `contextOnly: true`. `showVersions` chỉ thêm phiên bản của chủ thể nằm trong góc nhìn, trừ phiên bản đang được chọn. `filters.provisionKinds` cho giao diện biết bộ lọc đang dùng. Đây là giảm độ chi tiết hiển thị, không xóa phần nội dung khỏi tập dữ liệu xuất.

`relationTypes` là danh sách hoặc `Set` kiểu **quan hệ ngữ nghĩa** được hiển thị. Bộ lọc này không xóa các cạnh điều hướng/cấu trúc cần thiết cho cây. Không truyền một chuỗi đơn lẻ.

`metadataFor()` trả các trường metadata ở cấp trên cùng và trong `metadata`, cùng `identity`, `kind`, `entityCollection`, `sourceEntity`, `sourceIds`, `evidenceIds`, `provenance`, `temporal`, `status` và `versionCandidateIds`. Với nhóm ảo, `sourceEntity` là `null`, `virtual` là `true` và `definition` giải thích cách nhóm được tạo. Định nghĩa nhóm được cache trong lần dựng góc nhìn; chọn nhóm không dựng lại một graph lớn.

`ontologyProjection()` trả các lớp khái niệm Document, Provision, Version, Relation, Effect, Assertion, Evidence, Source, Metadata, Bitemporal và Provenance. Các nút có `schema: true`, `virtual: true`, `fields` và mô tả. Đây là sơ đồ để học mô hình, không phải các bản ghi mẫu đã thu thập.

Chỉ mục nội bộ giữ tham chiếu đến bản ghi. Sửa `item.metadata` trên bản ghi đang có vẫn được nhìn thấy. Nếu thay thế bản ghi trong cùng mảng mà không đổi chiều dài, hoặc sửa các trường liên kết, gọi `LegalKGModel.invalidate(data)` hoặc chuẩn hóa thành một đối tượng dữ liệu mới trước khi dựng lại.

## 8. Kiểm tra

Chạy `node tests/validate-model.mjs`. Bộ kiểm tra dùng dữ liệu đi kèm và fixture hư cấu trong mã kiểm thử; fixture không được nhập vào `dist/data.json`.

Các ca kiểm tra bao gồm tương thích 1.0, giữ nguyên nội dung nguồn, metadata độc lập, loại và namespace mở, phạm vi thiếu dữ liệu, hai chiều thời gian với múi giờ, đầu mút không bao gồm, phiên bản toàn văn, xung đột cây, lọc quan hệ tương lai, giới hạn graph lớn, đường dẫn chọn sâu và việc không xuất các nhóm điều hướng thành dữ liệu nguồn.
