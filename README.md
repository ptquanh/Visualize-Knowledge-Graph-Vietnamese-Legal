# Pháp luật Graph — MVP

Trang HTML/JavaScript tĩnh với giao diện graph làm màn hình chính: nút tròn, cạnh cong mảnh, bố cục lực, kéo thả, thu phóng và di chuyển vùng nhìn. Dùng một bộ văn bản thật để tra cứu theo ngày, mở thành phần, xem quan hệ sửa đổi/bãi bỏ/hợp nhất và đối chiếu nguồn. Không cần framework hoặc cơ sở dữ liệu để chạy bản này.

## GitHub Pages

Địa chỉ sau khi triển khai thành công: [https://ptquanh.github.io/Visulize-Knowledge-Graph-Vietnamese-Legal/](https://ptquanh.github.io/Visulize-Knowledge-Graph-Vietnamese-Legal/).

Thiết lập một lần tại **Settings → Pages → Build and deployment → Source → GitHub Actions**. Sau đó mở **Actions → Deploy to GitHub Pages → Run workflow**, chọn nhánh `main` để triển khai ngay.

Workflow [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) tự chạy mỗi lần push lên `main`, kiểm tra dữ liệu, ứng dụng và chế độ cây bằng Node.js 24, rồi xuất bản toàn bộ thư mục `dist` cùng các PDF nguồn. Chỉ triển khai khi tất cả kiểm tra thành công; trạng thái và URL của mỗi lần triển khai nằm trong workflow và environment `github-pages`. Các đường dẫn tài nguyên là tương đối nên dùng được dưới đường dẫn tên repository.

Tham khảo: [quy trình GitHub Pages tùy chỉnh](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) và [cấu hình nguồn xuất bản](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Chạy tại máy

Phục vụ thư mục `dist` bằng một static server để dùng đầy đủ cả graph và các PDF đã lưu. Có thể mở `dist/index.html` trực tiếp để xem graph; `data.js` nạp dữ liệu cùng trang nên phần graph không phụ thuộc vào `fetch()`. Khi mở bằng giao thức `file:`, hãy dùng liên kết nguồn chính thức để đọc PDF.

Ví dụ:

```bash
python3 -m http.server 8080 --directory dist
```

Sau đó mở `http://localhost:8080/`.

## Cách thử nhanh

1. Graph mở ngay khi vào trang. Kéo nền để di chuyển, cuộn để thu phóng, kéo một nút để bố trí lại; chọn nút để mở bảng chi tiết.
   Nút **Dạng cây** chuyển sang sơ đồ phân cấp từ trên xuống, với thẻ bo góc và đường nối nhánh. Bấm **Dạng graph** để trở lại. Ngày tra cứu, các lớp dữ liệu và nút đang chọn được giữ khi đổi chế độ.
2. Chọn điểm a khoản 4 Điều 42 của Luật Giao dịch điện tử. Đổi ngày tra cứu giữa **30/06/2025** và **01/07/2025** để xem hai phiên bản tóm tắt và nguồn tương ứng.
3. Chọn Điều 41 hoặc khoản 8 Điều 3 của Luật Giao dịch điện tử để xem quan hệ bãi bỏ từ 01/07/2025. Nội dung lịch sử vẫn được giữ để đối chiếu.
4. Bật/tắt lớp thành phần, phiên bản và quan hệ để xem mạng ở mức chi tiết mong muốn. Nút căn toàn bộ graph đưa các nút về trong vùng nhìn.
5. Dùng chức năng xuất JSON để lấy dữ liệu; nhập JSON để nạp một bộ dữ liệu cùng schema. Bộ đã nhập chỉ lưu trong trình duyệt hiện tại. Phần nguồn cho phép mở PDF, xem nguồn đối chiếu và trở về bộ dữ liệu ban đầu.

Trong chế độ cây, dùng **+ / −** trên thẻ để mở hoặc thu nhánh; **Mở tất cả** và **Thu gọn** điều khiển toàn cây. Tìm kiếm một điều khoản sẽ mở các nhánh tổ tiên để đưa thẻ đó vào vùng nhìn. Cây dùng các cạnh cấu trúc `VIEW_CONTEXT`, `HAS_PART`, `HAS_VERSION`; các quan hệ sửa đổi, bãi bỏ và hợp nhất được xem tại bảng chi tiết và trong chế độ graph.

## Dữ liệu đã nạp

| Văn bản | Vai trò | Mốc dùng trong MVP |
| --- | --- | --- |
| 20/2023/QH15 — Luật Giao dịch điện tử | Luật gốc và các thành phần được chọn | Có hiệu lực từ 01/07/2024 |
| 60/2024/QH15 — Luật Dữ liệu | Căn cứ sửa đổi/bãi bỏ tại Điều 44 khoản 2 | Có hiệu lực từ 01/07/2025 |
| 42/VBHN-VPQH — hợp nhất Luật Giao dịch điện tử | Metadata và quan hệ hợp nhất | Ngày xác thực 27/02/2025; không tạo ngày hiệu lực mới |

Tổng cộng: **3 văn bản, 15 thành phần, 16 phiên bản tóm tắt, 36 quan hệ, 3 tác động pháp lý, 10 nguồn và 20 bản ghi bằng chứng**. Các lớp hiển thị giúp giảm số nút/cạnh trên màn hình; bản xuất giữ toàn bộ quan hệ và ID. Các cạnh pháp lý dùng đúng định danh điều/khoản/điểm nguồn và đích.

Nội dung trong khung đọc được ghi rõ là **tóm tắt chuẩn hóa**, không phải nguyên văn điều luật. Hai PDF chính thức đã được tải, giữ nguyên byte và lưu trong `dist/source-files/`, có số trang và SHA-256 trong từng bản ghi nguồn. Luật 20 gồm 30 trang; Luật 60 gồm 23 trang. Bản hợp nhất chỉ nạp hồ sơ và quan hệ, chưa trích xuất toàn văn.

## Nguồn chính thức

- Hồ sơ Luật 20: https://vanban.chinhphu.vn/?classid=1&docid=208421&pageid=27160
- PDF Luật 20: https://datafiles.chinhphu.vn/cpp/files/vbpq/2023/8/luat20-2023-qh15..pdf
- Hồ sơ Luật 60: https://chinhphu.vn/?classid=1&docid=212488&pageid=27160&typegroupid=3
- PDF Luật 60: https://datafiles.chinhphu.vn/cpp/files/vbpq/2025/01/luat60.pdf
- Hồ sơ hợp nhất: https://congbao.chinhphu.vn/van-ban/van-ban-hop-nhat-so-42-vbhn-vpqh-44500/55559.htm

Định danh VBPL tương ứng: `165913`, `174877`, `179833`. Các URL VBPL gốc được giữ trong dữ liệu. Một số lượt tải trực tiếp VBPL trả lỗi truy cập; bản PDF đã lưu được tải từ Cổng Chính phủ/Công báo chính thức. Đây là bộ dữ liệu đã thu thập và đối chiếu có chủ đích, chưa phải kết nối đồng bộ trực tiếp với VBPL.

`research/vbpl-seed-evidence.json` là đầu vào nghiên cứu trước bước tải PDF. Thông tin nguồn đã tải và hash xác thực được cập nhật trong `dist/data.json`, là bộ dữ liệu ứng dụng sử dụng.

## Mô hình để phát triển knowledge graph

| Tập dữ liệu | Trách nhiệm |
| --- | --- |
| `documents` | Định danh văn bản, cơ quan, số hiệu, ngày ban hành/hiệu lực/xác thực |
| `provisions` | Thành phần Điều/Khoản/Điểm; `documentId`, `parentId` tạo cấu trúc |
| `versions` | Nội dung tóm tắt theo khoảng thời gian của một thành phần |
| `relations` | Cạnh có kiểu: `HAS_PART`, `HAS_VERSION`, `AMENDS`, `REPEALS`, `CONSOLIDATES`, `INCORPORATES_AMENDMENT_FROM` |
| `effects` | Tác động sửa đổi/bãi bỏ, nguồn điều khoản, đối tượng và ngày tác động |
| `sources` | Nguồn chính thức, URL gốc, PDF đã lưu, mã hash |
| `evidence` | Vị trí điều khoản, số trang, nguồn và nội dung mô tả căn cứ |
| `assertions` | Mệnh đề có bằng chứng, thời điểm ghi nhận và mốc pháp lý |

Khoảng thời gian dùng quy ước **[validFrom, validTo)**: bao gồm ngày bắt đầu, không bao gồm ngày kết thúc. `validTo: null` chỉ có nghĩa chưa xác định mốc kết thúc trong bộ dữ liệu đã nạp. Không suy ra rằng một quy định chắc chắn còn hiệu lực tại mọi thời điểm về sau. Trường hiệu lực `01/01/1900` trên hồ sơ Công báo bản hợp nhất được loại khỏi dữ liệu chuẩn hóa.

`relations.from/to` có thể trỏ đến văn bản, thành phần hoặc phiên bản. Khi nhập graph database, tạo tất cả node trước rồi tạo cạnh bằng ID; giữ `evidenceIds` và nguồn để truy xuất căn cứ. Những thông tin điều hướng giao diện như Trung ương và ngày đang xem không tự trở thành quan hệ pháp lý.

## Cấu trúc mã

- `dist/index.html`, `styles.css`, `app.js`: giao diện, bộ lọc, mô hình hiển thị và bảng chi tiết.
- `dist/graph.js`: renderer SVG, mô phỏng lực, kéo thả, pan/zoom và chọn nút.
- `dist/tree.js`: renderer cây phân cấp, thẻ bo góc, bố cục từ trên xuống và mở/thu nhánh.
- `dist/data.json`: dữ liệu trao đổi cho phát triển graph.
- `dist/data.js`: cùng dữ liệu ở dạng script để chạy khi mở HTML trực tiếp.
- `dist/source-files/`: PDF chính thức.
- `tools/build_dataset.py`: chuyển dữ liệu nghiên cứu sang schema của MVP.
- `tests/`: kiểm tra toàn vẹn dữ liệu, thời gian, nguồn và nhập dữ liệu.

Chạy kiểm tra:

```bash
node tests/validate-data.mjs
node tests/validate-app.mjs
node tests/validate-tree.mjs
node --check dist/app.js
node --check dist/graph.js
node --check dist/tree.js
```

Importer kiểm tra ID trùng, tham chiếu thiếu, vòng lặp cấu trúc, ngày không hợp lệ và khoảng thời gian sai. Chuỗi nhập được hiển thị bằng `textContent`; URL chỉ cho phép HTTP/HTTPS hoặc liên kết PDF tương đối an toàn.

## Phạm vi hiện tại

MVP chỉ bao phủ các thành phần được chọn và các thay đổi tại mốc 01/07/2025; chưa rà soát toàn bộ sửa đổi về sau. Chưa có backend crawler, lịch đồng bộ, graph database hoặc tìm kiếm ngữ nghĩa. Có thể tiếp tục bằng một pipeline thu thập hợp lệ, lưu snapshot nguồn, trích xuất cấu trúc và kiểm duyệt quan hệ trước khi nhập Neo4j/RDF.
