# Pháp luật Graph — KG Lab

Không gian lab bằng HTML/JavaScript để khám phá văn bản pháp luật bằng graph và cây, phân tích nguồn mới, xem trước cấu trúc và chuẩn bị dữ liệu cho knowledge graph. Giao diện có nút tròn, cạnh cong, bố cục lực, kéo thả và thu phóng; phần dữ liệu giữ riêng văn bản, thành phần, phiên bản nội dung và bằng chứng nguồn. Không cần framework hoặc cơ sở dữ liệu để chạy.

**Schema có thể mở rộng cho nhiều loại văn bản; bộ nguồn đi kèm hiện chỉ có ba văn bản với các thành phần được chọn.** Chế độ **Mô hình KG** giải thích thiết kế khái niệm, còn chế độ **Dữ liệu đã nạp** hiển thị các bản ghi thực sự có trong trình duyệt. Chi tiết mô hình nằm tại [docs/schema.md](docs/schema.md).

## Hai bản triển khai

**GitHub Pages là bản xem nhanh độc lập; Docker trên PC cá nhân là bản đầy đủ gồm giao diện và API đọc nguồn.** Hai bản dùng chung mã graph, parser và schema dữ liệu. PC tắt thì Pages tiếp tục phục vụ dữ liệu đã công bố, còn domain Docker cần PC, Docker và kết nối mạng hoạt động.

| Bản | Dùng khi | Dữ liệu và kết nối |
| --- | --- | --- |
| [GitHub Pages](https://ptquanh.github.io/Visualize-Knowledge-Graph-Vietnamese-Legal/) | Xem nhanh, giới thiệu cấu trúc KG và mở dataset minh họa | Static hosting; `apiUrl` mặc định để trống, có các nguồn đã lưu |
| Docker trên PC | Thử lấy URL mới, phân tích và làm việc với graph | Giao diện cùng API `/api/source`; domain riêng qua Cloudflare Tunnel |

Dữ liệu người dùng nhập vẫn lưu trong trình duyệt và trao đổi bằng JSON. Bản Docker hiện chưa có database dùng chung hoặc đồng bộ dữ liệu tự động với Pages.

### Chạy Docker nhanh

Từ thư mục gốc repository, tạo `.env` từ `.env.example` một lần. PowerShell dùng `Copy-Item .env.example .env`; Linux/macOS dùng `cp .env.example .env`.

```bash
docker compose up -d --build
```

Mở [http://localhost:8080/](http://localhost:8080/). API đọc nguồn đã được cấu hình cùng website; không phải sửa cấu hình Pages để chạy local.

**Hướng dẫn domain, token tunnel, vận hành PC và sao lưu: [docs/self-hosting.md](docs/self-hosting.md).** Bản có domain dùng thêm `compose.tunnel.yaml`. Đặt token connector của Cloudflare Tunnel vào `CF_TOKEN` trong `.env`, rồi map domain tới `http://app:8787` trong Cloudflare dashboard. Token lưu riêng ở `.env`; không cần khai báo domain trong biến môi trường. Khi chỉ chạy localhost, có thể để `CF_TOKEN` trống.

## GitHub Pages — bản xem nhanh

Địa chỉ sau khi triển khai thành công: [https://ptquanh.github.io/Visualize-Knowledge-Graph-Vietnamese-Legal/](https://ptquanh.github.io/Visualize-Knowledge-Graph-Vietnamese-Legal/).

Thiết lập một lần tại **Settings → Pages → Build and deployment → Source → GitHub Actions**. Sau đó mở **Actions → Deploy to GitHub Pages → Run workflow**, chọn nhánh `main` để triển khai ngay.

Workflow [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) tự chạy mỗi lần push lên `main`, chạy toàn bộ `tests/validate-*.mjs` và kiểm tra cú pháp các tệp JavaScript bằng Node.js 24, rồi xuất bản thư mục `dist` cùng các PDF nguồn. Chỉ triển khai khi tất cả kiểm tra thành công; trạng thái và URL của mỗi lần triển khai nằm trong workflow và environment `github-pages`. Các đường dẫn tài nguyên là tương đối nên dùng được dưới đường dẫn tên repository.

CI kiểm tra cấu hình Compose với `CF_TOKEN` giả định; không cần token thật và không kết nối tunnel. Kết nối domain tới PC được kiểm tra riêng khi triển khai Docker.

Tham khảo: [quy trình GitHub Pages tùy chỉnh](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) và [cấu hình nguồn xuất bản](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Chạy bản tĩnh tại máy

Phục vụ thư mục `dist` bằng một static server để dùng lab, các URL nguồn và PDF đã lưu trong cùng môi trường HTTP. Có thể mở `dist/index.html` trực tiếp để xem bộ nguồn đi kèm vì `data.js` nạp dữ liệu cùng trang; để thử phân tích nguồn và lưu dữ liệu ổn định, nên dùng static server hoặc GitHub Pages.

Ví dụ:

```bash
python3 -m http.server 8080 --directory dist
```

Sau đó mở `http://localhost:8080/`.

## Cách thử nhanh

1. Khám phá đường dẫn **Pháp luật Việt Nam → Phạm vi → Cơ quan ban hành → Loại văn bản → Văn bản → Thành phần**. Chọn một nút để xem chi tiết; kéo nền để di chuyển, cuộn để thu phóng và kéo nút để bố trí lại.
2. Bấm **Dạng cây** để xem cấu trúc từ trên xuống. Dùng **+ / −** trên thẻ để mở/thu nhánh, hoặc **Mở tất cả** và **Thu gọn**. Bấm **Dạng graph** để trở lại. Tìm kiếm một thành phần sẽ mở đường dẫn tổ tiên cần thiết để đưa nó vào vùng nhìn.
3. **Thông tin node mặc định tắt.** Bật khi cần xem tên, mô tả, ID, nguồn và các trường thời gian. Tên và mô tả node có thể biên tập cho bài thực hành; các giá trị `metadata.name` và `metadata.description` được lưu riêng với tiêu đề, số hiệu và nội dung nguồn.
4. Bấm **Mô hình KG** để xem các lớp khái niệm như Document, Provision, Version, Source, Evidence và Bitemporal; bấm **Dữ liệu đã nạp** để quay lại. Các lớp trong sơ đồ khái niệm không phải văn bản đã thu thập.
5. Chọn một văn bản hoặc **Tất cả văn bản đã nạp**, rồi điều chỉnh lớp thành phần, phiên bản và quan hệ. **Mức cấu trúc** có các lựa chọn **Tất cả thành phần**, **Đến Điều**, **Phần / Chương / Mục**; giới hạn hiển thị có 250, 500 hoặc 1.000 node. Bộ lọc và giới hạn chỉ thay đổi góc nhìn; JSON xuất vẫn giữ toàn bộ dữ liệu.
6. Với bộ nguồn đi kèm, chọn điểm a khoản 4 Điều 42 của Luật Giao dịch điện tử và đổi ngày giữa **30/06/2025** và **01/07/2025** để xem hai phiên bản tóm tắt. Điều 41 và khoản 8 Điều 3 có căn cứ bãi bỏ từ 01/07/2025; nội dung lịch sử được giữ để đối chiếu.
7. Bấm **Phân tích nguồn** để tạo bản xem trước từ URL hoặc nội dung của bạn, theo hướng dẫn dưới đây. Phần **Nguồn** cho phép xem nguồn đối chiếu, mở các PDF đã lưu và khôi phục bộ dữ liệu đi kèm.

Cây dùng các cạnh điều hướng/cấu trúc `VIEW_CONTEXT`, `HAS_PART`, `HAS_VERSION`. Quan hệ sửa đổi, bãi bỏ và hợp nhất giữ đúng đầu mút nguồn/đích, được xem trong bảng chi tiết và chế độ graph. Các nhóm Phạm vi, Cơ quan và Loại văn bản phục vụ điều hướng; chúng không xác lập thứ bậc hay hiệu lực pháp luật.

## Phân tích nguồn: URL → xem trước → thêm vào graph

Hộp thoại có ba cách nhập: **URL công khai**, **Dán nội dung** với URL nguồn không bắt buộc, hoặc **Tải tệp TXT/HTML/Markdown**. Nội dung dán và tệp văn bản được xử lý trong trình duyệt. Giới hạn tệp là 8 MB; tải PDF tại máy chưa được hỗ trợ. Với PDF công khai, dùng URL; với PDF tại máy, trích xuất thành TXT/HTML trước khi tải lên.

Luồng làm việc:

1. Chọn nguồn và bấm **Phân tích nguồn**. Có thể hủy trong khi chờ; hủy hoặc lỗi truy cập giữ lại nội dung đã nhập và chưa thêm gì vào graph.
2. Xem số thành phần, phiên bản, cạnh cấu trúc; kiểm tra các tab **Cấu trúc**, **Văn bản nguồn** và **Cần rà soát**. Bản phân tích được gắn **Chưa kiểm duyệt**. Bản xem trước có thể rút gọn phần hiển thị, còn cấu trúc nhận dạng đầy đủ được giữ trong dữ liệu phân tích.
3. Chỉnh **Tên văn bản từ nguồn** nếu bộ nhận dạng đọc sai, rồi đặt **Tên node cho lab**, **Mô tả node**, loại văn bản, cơ quan và phạm vi. Nhãn phục vụ lab được lưu riêng với chữ trích xuất và căn cứ nguồn.
4. Bấm **Thêm vào graph** để nhập kết quả. Hộp thoại chỉ tự đóng sau khi thêm thành công; lỗi kiểm tra giữ nguyên bản xem trước để sửa. Ứng dụng mở văn bản nhập ở dạng cây, giữ lựa chọn bật/tắt metadata của bạn. Văn bản có hơn 100 thành phần tự mở ở mức **Đến Điều**; có thể chọn **Tất cả thành phần** và tăng giới hạn node để xem sâu hơn.

### Nguồn mẫu đã thử

Nút mẫu ưu tiên [hồ sơ Luật Giao dịch điện tử trên Cổng Chính phủ](https://vanban.chinhphu.vn/?classid=1&docid=208421&pageid=27160), có liên kết đến [PDF chính thức](https://datafiles.chinhphu.vn/cpp/files/vbpq/2023/8/luat20-2023-qh15..pdf). Luồng này đã được thử trên trình duyệt: bộ phân tích đọc hồ sơ, theo PDF đính kèm và nhận dạng **53 Điều, 8 Chương, 5 Mục, tổng cộng 516 thành phần ứng viên**, với **2 nguồn** để lưu riêng hồ sơ và nội dung PDF.

Đây là kết quả nhận dạng của lần thử nguồn thực tế, không phải xác nhận rằng mọi thành phần đều đúng. Khoảng trắng, dấu tiếng Việt, thứ tự dòng hoặc cách tách khoản/điểm từ PDF có thể sai. Phần chữ trích xuất được giữ để đối chiếu; hệ thống không tự sửa nội dung pháp lý. Khi nguồn hoặc bộ phân tích thay đổi, kết quả đếm có thể thay đổi.

### Truy cập trực tiếp, Jina Reader và VBPL

Với URL VBPL mới dạng `/van-ban/chi-tiet/...--UUID`, ứng dụng ưu tiên **API đọc nguồn của lab nếu đã cấu hình**, sau đó thử bản HTML đã thu thập khớp URL trong `dist/source-snapshots/`. Giao diện ghi rõ khi sử dụng bản đã lưu và thời điểm thu thập; đây không phải lần tải trực tiếp mới từ VBPL. Bản triển khai Pages mặc định chưa cấu hình một API đang hoạt động.

**URL Nghị định 417/2026/NĐ-CP đã dùng được trong kho nguồn:** mở **Phân tích nguồn**, dán URL VBPL hoặc chọn nút mẫu **Thử URL VBPL · Nghị định 417/2026/NĐ-CP**, rồi phân tích. Nguồn HTML thực được thu thập lúc **22:38:26 ngày 27/11/2026 (UTC+7)**, SHA-256 `82cbeebc28093a8a22158356d990efe8107f405bc0039740b0c6e1c938546381`. Bộ đọc phân tích chính HTML đã lưu thành **7 chương, 2 mục, 31 điều, 104 khoản, 155 điểm, 62 đoạn — 361 thành phần ứng viên**. Đây không phải graph mẫu được chọn theo số hiệu. Các kết quả vẫn cần đối chiếu và kiểm duyệt.

VBPL mới nhúng toàn văn trong dữ liệu React Flight của trang. `dist/vbpl.js` đọc chuỗi JSON và tham chiếu nội dung một cách thụ động, kiểm tra UUID và giữ metadata riêng; không thực thi script. Việc HTML có script `_fec_sbu` chưa đủ để kết luận nó là trang chặn: nếu có hồ sơ và toàn văn phù hợp, bộ đọc sử dụng phần nội dung đó. Trang chặn thực sự, phản hồi 403 và nội dung không đúng văn bản vẫn bị từ chối.

**Để dán URL mới và tải qua API của lab:** dùng [bản Docker trên PC](docs/self-hosting.md). Node phục vụ giao diện và cấu hình runtime trỏ tới `/api/source` cùng website. API tải HTML công khai bằng yêu cầu thông thường, kiểm tra văn bản và trả HTML kèm checksum/thời điểm thu thập; bộ phân tích tại trình duyệt tạo bản xem trước. API không tự giải CAPTCHA hoặc vượt trang từ chối. Các URL VBPL cũ theo `ItemID`, PDF và website khác vẫn dùng luồng đọc hiện có.

GitHub Pages giữ `apiUrl: ''` để tiếp tục là bản xem nhanh độc lập. Nếu sau này cần một frontend gọi API riêng, [server/README.md](server/README.md) có hợp đồng HTTP, CORS và các lựa chọn API-only bằng Node, Railway hoặc Cloudflare Workers. Các host này là tùy chọn; repo chưa có backend công khai được cấu hình sẵn.

Khi chưa có API hoặc bản nguồn khớp URL, ứng dụng thử đọc URL trực tiếp. **Cho phép gửi URL công khai này tới Jina Reader mặc định tắt.** Nếu trình duyệt không đọc được toàn văn hoặc cần trích xuất PDF, người dùng có thể chủ động bật lựa chọn này; URL sẽ được gửi đến [Jina Reader](https://jina.ai/reader/), một dịch vụ bên thứ ba. Việc cho phép Reader không tự gửi nội dung dán hoặc tệp tải lên tới dịch vụ đó.

Trong các lần kiểm tra, VBPL có thể từ chối truy cập tự động hoặc không cho phép đọc từ trình duyệt qua CORS. Với hồ sơ khớp một văn bản trong bộ nguồn, giao diện có thể đề xuất **URL PDF chính thức tương ứng** tại Cổng Chính phủ và nói rõ việc đổi nguồn. Chọn đề xuất sẽ đọc nội dung mới từ URL đó; không thay kết quả phân tích bằng graph mẫu. Nếu nguồn vẫn bị chặn, dùng cách dán toàn văn hoặc tải TXT/HTML/Markdown. Không coi trang lỗi, trang danh mục hoặc hồ sơ thiếu toàn văn là nội dung luật đã được nhập.

## Định danh, snapshot và kiểm duyệt

Với luồng URL, ID văn bản dựa trên URL hồ sơ được chuẩn hóa; nếu từ hồ sơ đọc sang tệp đính kèm, URL hồ sơ vẫn là căn cứ định danh logic. Sửa nhãn node không đổi định danh này. Snapshot nội dung và các phiên bản, nguồn, bằng chứng có định danh riêng để giữ các lần trích xuất khác nhau; dữ liệu nguồn cùng ID nhưng khác nội dung bị kiểm tra trước khi gộp.

Cùng một luật xuất hiện ở URL khác có thể tạo văn bản logic khác. Nếu trùng số hiệu với một bản ghi đã nạp, bản xem trước cảnh báo để đối chiếu; đây chỉ là ứng viên trùng danh tính. Hệ thống chưa tự gộp các URL, chưa tự tạo quan hệ `SAME_AS`, và không thay bộ nguồn đã đối chiếu bằng một bản trích xuất mới.

Mỗi bản trích xuất giữ URL, cách tải, thời điểm thu thập, nội dung `extractedText`, snapshot và trạng thái `unreviewed`. Các `sourceSpan`/`contentSpan` chỉ tới dòng và khoảng ký tự trong chuỗi đã trích xuất, với đầu mút kết thúc không bao gồm. Đây không phải vị trí byte trong PDF. Hash của `extractedText` cũng được phân biệt với SHA-256 của byte PDF gốc đã lưu trong bộ nguồn đi kèm.

Với VBPL mới, `sourceResponseSha256` là SHA-256 của HTML UTF-8 đã lấy, còn `extractedTextSha256` là hash riêng của chữ đã trích xuất. Metadata VBPL được giữ thành nguồn JSON riêng, căn cứ từng trường có JSON Pointer; `agencyName` là cơ quan ban hành, không dùng đơn vị biên tập `organization` để thay thế. `retrievedAt` giữ thời điểm lấy nguồn và `recordedAt` của phiên bản giữ thời điểm phân tích/ghi nhận. Nguồn được lưu không tự cập nhật theo website; lần thu thập mới cần tạo snapshot mới và kiểm tra thay đổi.

Bộ phân tích tạo quan hệ cấu trúc từ thành phần nhận dạng được. Số hiệu được nhắc đến trong văn bản chỉ trở thành **tham chiếu ứng viên**; chưa tự trở thành `AMENDS`, `REPEALS` hay một kết luận hiệu lực. Ngày hiệu lực của văn bản không được áp xuống mọi điều khoản hoặc phiên bản. Các phiên bản trích xuất mới giữ khoảng hiệu lực pháp lý chưa biết cho đến khi có căn cứ được kiểm duyệt.

## Bộ nguồn đi kèm: phạm vi đã nạp

| Văn bản | Vai trò | Mốc dùng trong MVP |
| --- | --- | --- |
| 20/2023/QH15 — Luật Giao dịch điện tử | Luật gốc và các thành phần được chọn | Có hiệu lực từ 01/07/2024 |
| 60/2024/QH15 — Luật Dữ liệu | Căn cứ sửa đổi/bãi bỏ tại Điều 44 khoản 2 | Có hiệu lực từ 01/07/2025 |
| 42/VBHN-VPQH — hợp nhất Luật Giao dịch điện tử | Metadata và quan hệ hợp nhất | Ngày xác thực 27/02/2025; không tạo ngày hiệu lực mới |

Tổng cộng trong bộ nguồn ban đầu: **3 văn bản, 15 thành phần, 16 phiên bản tóm tắt, 36 quan hệ, 3 tác động pháp lý, 10 nguồn và 20 bản ghi bằng chứng**. Đây là tập được chọn để kiểm tra thay đổi tại mốc 01/07/2025, không phải toàn bộ pháp luật Việt Nam hoặc toàn văn của ba văn bản. Kết quả phân tích nguồn do bạn thêm vào được lưu riêng với trạng thái và phạm vi tương ứng.

Nội dung của bộ nguồn trong khung đọc được ghi rõ là **tóm tắt chuẩn hóa**, không phải nguyên văn điều luật. Hai PDF chính thức đã được tải, giữ nguyên byte và lưu trong `dist/source-files/`, có số trang và SHA-256 trong từng bản ghi nguồn. Luật 20 gồm 30 trang; Luật 60 gồm 23 trang. Bản hợp nhất chỉ nạp hồ sơ và quan hệ, chưa trích xuất toàn văn. Các nhãn thời gian chỉ phản ánh căn cứ đã nạp; không khẳng định đã rà soát mọi sửa đổi về sau.

## Nguồn chính thức

- Hồ sơ Luật 20: https://vanban.chinhphu.vn/?classid=1&docid=208421&pageid=27160
- PDF Luật 20: https://datafiles.chinhphu.vn/cpp/files/vbpq/2023/8/luat20-2023-qh15..pdf
- Hồ sơ Luật 60: https://chinhphu.vn/?classid=1&docid=212488&pageid=27160&typegroupid=3
- PDF Luật 60: https://datafiles.chinhphu.vn/cpp/files/vbpq/2025/01/luat60.pdf
- Hồ sơ hợp nhất: https://congbao.chinhphu.vn/van-ban/van-ban-hop-nhat-so-42-vbhn-vpqh-44500/55559.htm

Định danh VBPL tương ứng: `165913`, `174877`, `179833`. Các URL VBPL gốc được giữ trong dữ liệu. Một số lượt tải trực tiếp VBPL trả lỗi truy cập; bản PDF đã lưu được tải từ Cổng Chính phủ/Công báo chính thức. Đây là bộ dữ liệu đã thu thập và đối chiếu có chủ đích, chưa phải kết nối đồng bộ trực tiếp với VBPL.

`research/vbpl-seed-evidence.json` là đầu vào nghiên cứu trước bước tải PDF. Thông tin nguồn đã tải và hash xác thực được cập nhật trong `dist/data.json`, là bộ dữ liệu ứng dụng sử dụng.

## Mô hình để phát triển knowledge graph

Schema dùng cây thành phần đệ quy qua `documentId` và `parentId`, không khóa mọi văn bản vào một chuỗi Điều → Khoản → Điểm. Có thể biểu diễn Phần, Chương, Mục, Tiểu mục, Điều, Khoản, Điểm, Đoạn, Phụ lục, Bảng hoặc loại mở rộng; văn bản không cần có đủ mọi cấp. Loại văn bản, cơ quan và phạm vi cũng là dữ liệu mở. Khả năng biểu diễn một loại không có nghĩa parser đã nhận dạng hoàn chỉnh loại đó hoặc đã thu thập đủ văn bản thuộc loại đó.

| Tập dữ liệu | Trách nhiệm |
| --- | --- |
| `documents` | Định danh văn bản, cơ quan, số hiệu, ngày ban hành/hiệu lực/xác thực |
| `provisions` | Thành phần đệ quy với danh mục `kind` mở; `documentId`, `parentId` tạo cấu trúc |
| `versions` | Phiên bản của thành phần hoặc toàn văn bản; nội dung trích xuất và tóm tắt được phân loại riêng |
| `relations` | Cạnh có kiểu: `HAS_PART`, `HAS_VERSION`, `AMENDS`, `REPEALS`, `CONSOLIDATES`, `INCORPORATES_AMENDMENT_FROM` |
| `effects` | Tác động sửa đổi/bãi bỏ, nguồn điều khoản, đối tượng và ngày tác động |
| `sources` | URL, PDF đã lưu hoặc snapshot chữ trích xuất, thời điểm thu thập, hash và phương thức tải |
| `evidence` | Vị trí điều khoản, trang hoặc khoảng ký tự/dòng, nguồn và nội dung mô tả căn cứ |
| `assertions` | Mệnh đề có bằng chứng, thời điểm ghi nhận và mốc pháp lý |

Mỗi thực thể có thể mang `metadata` độc lập với nội dung nguồn. Nhật ký nhập, cảnh báo và ứng viên tham chiếu được giữ cùng dữ liệu lab. Các ID là định danh, không dùng tên có thể biên tập làm khóa. Khi nhập graph database, tạo node trước rồi tạo cạnh theo ID; giữ `sourceIds` và `evidenceIds` để truy xuất căn cứ.

### Hai chiều thời gian — bitemporal

| Chiều thời gian | Trường | Câu hỏi mô hình trả lời |
| --- | --- | --- |
| Pháp lý | `validFrom`, `validTo` | Bản ghi khẳng định nội dung hoặc quan hệ áp dụng trong khoảng ngày nào? |
| Ghi nhận | `recordedFrom`, `recordedTo` | Khẳng định đó được ghi nhận trong tập dữ liệu từ lúc nào đến lúc nào? |

Cả hai chiều dùng khoảng **[bắt đầu, kết thúc)** khi có các mốc: bao gồm đầu, không bao gồm cuối. Ví dụ về thiết kế, một khẳng định được nhập ngày 15/07 có thể mô tả hiệu lực bắt đầu từ 01/07; hai mốc phục vụ hai câu hỏi khác nhau. Ngày ban hành, xác thực, tải nguồn hoặc chạy bộ chuẩn hóa không tự trở thành hiệu lực pháp lý.

`null` giữ nghĩa **chưa biết/chưa được cung cấp**, không mặc nhiên có nghĩa đang hiệu lực, vĩnh viễn hoặc không giới hạn. Những bản ghi chưa đủ thời gian vẫn cần được đối chiếu nguồn; nhiều phiên bản có thể là ứng viên đồng thời. Nút **Tại ngày** phục vụ góc nhìn pháp lý theo dữ liệu đã nạp. Mô hình và API hỗ trợ chiều ghi nhận, nhưng lab chưa phải một backend lưu lịch sử giao dịch đầy đủ cho nhiều người dùng.

Ngày xác thực bản hợp nhất được lưu riêng với ngày có hiệu lực. Trường `01/01/1900` trên hồ sơ Công báo bản hợp nhất không được dùng làm hiệu lực thật trong bộ nguồn chuẩn hóa. Xem quy tắc, API và định hướng snapshot/định danh tại [docs/schema.md](docs/schema.md).

Những nhóm điều hướng do giao diện tạo được đánh dấu `virtual`/`projectionOnly`. Các nút và cạnh của **Mô hình KG** cũng là khái niệm để học và thiết kế. Chúng không được thêm vào JSON nguồn như các văn bản hay quan hệ pháp lý thực tế.

## Lưu trữ và trao đổi dữ liệu

**Thêm vào graph** hợp nhất bản phân tích đã kiểm tra cấu trúc vào bộ dữ liệu lab hiện tại. **Nhập JSON** nạp một bộ dữ liệu đầy đủ cùng schema; **Xuất JSON** lấy toàn bộ bản ghi, metadata, nguồn và căn cứ, kể cả nội dung đang bị ẩn bởi bộ lọc hoặc giới hạn hiển thị. Có thể khôi phục bộ nguồn ban đầu trong mục **Nguồn**.

Dữ liệu và chỉnh sửa lưu bằng `localStorage` của trình duyệt hiện tại khi bộ nhớ cho phép; xuất JSON để lưu hoặc chuyển sang trình duyệt khác. Dữ liệu trên máy bạn không tự đồng bộ sang máy khác, không ghi ngược vào repository và không tạo một kho dữ liệu lab dùng chung. GitHub Pages chỉ phục vụ ứng dụng tĩnh; API Docker hiện chưa lưu graph vào volume/database.

`localhost`, domain Docker và GitHub Pages là các origin khác nhau nên không tự chia sẻ `localStorage`. Trước khi đổi địa chỉ, xuất JSON ở bản cũ rồi nhập ở bản mới. Việc công bố một dataset lên Pages là bước riêng qua repository sau khi kiểm tra, không diễn ra tự động sau mỗi lần đọc URL.

## Cấu trúc mã

- `dist/index.html`, `dist/styles.css`, `dist/app.js`: giao diện, trạng thái, bộ lọc, metadata, nhập/xuất và bảng chi tiết.
- `dist/kg-model.js`: chuẩn hóa dữ liệu, kiểm tra tham chiếu, metadata, hai chiều thời gian, góc nhìn dữ liệu và mô hình khái niệm.
- `dist/ingest.js`: đọc nguồn, nhận dạng cấu trúc, snapshot, vị trí căn cứ và tạo bản xem trước chưa kiểm duyệt.
- `dist/vbpl.js`: giải mã hồ sơ và toàn văn VBPL mới đã nhúng trong HTML.
- `dist/source-client.js`, `dist/source-config.js`: kết nối API nguồn của lab hoặc bản HTML đã thu thập, xác minh SHA-256 và danh tính nguồn.
- `dist/source-snapshots/`: HTML nguồn thực trong JSON, URL, thời điểm thu thập và checksum; không chứa graph phân tích sẵn.
- `server/node.mjs`, `server/site-handler.mjs`: Node phục vụ giao diện + API khi bật `SERVE_UI=1`, hoặc chỉ phục vụ API.
- `server/source-api.mjs`, `server/worker.mjs`: handler nguồn dùng chung và bản Cloudflare Worker; không chạy bên trong GitHub Pages.
- `Dockerfile`, `compose.yaml`, `compose.tunnel.yaml`, `.env.example`: đóng gói ứng dụng trên PC và kết nối domain qua Cloudflare Tunnel; target Docker `api` dành cho nhu cầu chỉ chạy API.
- `dist/lab.js`, `dist/lab.css`: hộp thoại phân tích nguồn, bản xem trước, bước thêm vào graph và giao diện lab.
- `dist/graph.js`: renderer SVG, mô phỏng lực, kéo thả, pan/zoom và chọn nút.
- `dist/tree.js`, `dist/tree-ui.css`: renderer cây phân cấp, thẻ bo góc, bố cục từ trên xuống và mở/thu nhánh.
- `dist/data.json`, `dist/data.js`: bộ nguồn đi kèm ở dạng JSON và script; không phải tệp được ghi đè khi người dùng nhập dữ liệu trong trình duyệt.
- `dist/source-files/`: hai PDF chính thức của bộ nguồn đã lưu.
- `docs/schema.md`: đặc tả mô hình, quy tắc thời gian, metadata, định danh và API.
- `docs/self-hosting.md`: triển khai PC, domain riêng, bật/tắt ứng dụng, sao lưu và ranh giới giữa Pages/Docker.
- `tools/build_dataset.py`: chuyển dữ liệu nghiên cứu sang schema của MVP.
- `tests/validate-*.mjs`: kiểm tra bộ nguồn, mô hình, ứng dụng, cây, metadata renderer, bộ phân tích và luồng nhập vào lab.
- `.github/workflows/deploy-pages.yml`: cổng kiểm tra và triển khai GitHub Pages.

Chạy cùng cổng kiểm tra dùng trước khi triển khai (Node.js 24):

```bash
set -e
for test in tests/validate-*.mjs; do
  node "$test"
done
for script in dist/*.js; do
  node --check "$script"
done
```

Importer kiểm tra ID trùng, tham chiếu thiếu, vòng lặp cấu trúc, ngày không hợp lệ và khoảng thời gian sai. Chuỗi nhập được hiển thị bằng `textContent`; URL nguồn được kiểm tra trước khi dùng. Các fixture kiểm thử không được tự thêm vào bộ nguồn công khai. Kiểm tra tự động không chứng minh một nguồn từ xa luôn truy cập được; thử URL thực tế còn phụ thuộc CORS, phản hồi của website và dịch vụ trích xuất được người dùng cho phép.

## Phạm vi hiện tại

Bộ nguồn đã đối chiếu chỉ bao phủ các thành phần được chọn và các thay đổi tại mốc 01/07/2025; chưa rà soát toàn bộ sửa đổi về sau. Bản trích xuất mới là dữ liệu ứng viên chưa kiểm duyệt. Khả năng mở rộng schema cho nhiều loại văn bản không phải cam kết đã nhận dạng hoặc thu thập đầy đủ hệ thống pháp luật.

Lab chưa có backend crawler, lịch đồng bộ, OCR cho PDF quét, quản lý danh tính văn bản xuyên nhiều URL, graph database, tìm kiếm ngữ nghĩa hoặc chỉnh sửa cộng tác. Bước phát triển tiếp theo là bổ sung lưu snapshot nguồn bền vững, đối chiếu danh tính, quy trình kiểm duyệt cấu trúc/quan hệ và lịch sử ghi nhận trước khi đưa dữ liệu vào Neo4j/RDF hoặc một backend dùng chung.
