# Source API cho VBPL

API nhỏ này đọc **trang chi tiết VBPL công khai**, xác nhận toàn văn thuộc đúng UUID rồi trả HTML và checksum cho giao diện KG. Nó dùng cùng `dist/vbpl.js` với ứng dụng. Các lệnh triển khai bên dưới là hướng dẫn; repository không có sẵn một API công khai đã được triển khai.

GitHub Pages tiếp tục phục vụ `dist/`. API cần chạy trên một máy chủ Node.js hoặc một Worker riêng; thư mục `server/` không thể chạy như backend bên trong GitHub Pages.

## Hợp đồng HTTP

```text
GET /api/source?url=<URL chi tiết VBPL đã được URL-encode>
```

Phản hồi thành công:

```json
{
  "schemaVersion": "1.0",
  "requestedUrl": "https://vbpl.vn/van-ban/chi-tiet/...--uuid",
  "sourceUrl": "https://vbpl.vn/van-ban/chi-tiet/...--uuid",
  "capturedAt": "2026-11-27T10:00:00.000Z",
  "contentType": "text/html",
  "html": "HTML gốc của trang, chưa thực thi script",
  "sha256": "SHA-256 của chuỗi html được mã hóa UTF-8",
  "transport": "lab_source_api"
}
```

Các URL và hash trong ví dụ chỉ mô tả kiểu dữ liệu. API trả giá trị thực sau mỗi lần đọc thành công. `requestedUrl` là URL đầu vào đã chuẩn hóa; `sourceUrl` là URL cuối sau các chuyển hướng được kiểm tra. `capturedAt` là thời điểm thu thập, **không phải ngày có hiệu lực pháp lý**.

Lỗi có HTTP status khác 2xx và dạng `{code, message, error: {code, message, ...}}`. Giao diện nên hiển thị `message`, giữ URL người dùng đã nhập và không đưa lỗi thành nội dung pháp luật.

## Chạy bằng Node.js

Yêu cầu Node.js 24. Mã production chỉ dùng API chuẩn và module `node:http`, không có package runtime cần cài.

```bash
node server/node.mjs
```

Mặc định API lắng nghe ở `http://127.0.0.1:8787/api/source`. Có thể thay `PORT`, `HOST` và `ALLOWED_ORIGINS` qua biến môi trường. `HOST` mặc định chỉ là loopback. Khi triển khai lên một máy chủ có reverse proxy, cấu hình HTTPS tại proxy và cấu hình địa chỉ lắng nghe phù hợp với hạ tầng.

Ví dụ thay danh sách origin cho phép:

```bash
ALLOWED_ORIGINS='https://ptquanh.github.io,http://localhost:8080' node server/node.mjs
```

Giá trị này **thay thế** danh sách mặc định. Mỗi mục là origin chính xác, không có đường dẫn, không dùng `*`. Mặc định cho phép `https://ptquanh.github.io` và localhost/127.0.0.1 ở cổng 8080, 4173. CORS là cơ chế cho trình duyệt đọc phản hồi; đây là một endpoint nguồn công khai, không phải cơ chế đăng nhập.

## Triển khai Cloudflare Worker

`worker.mjs` là module Worker dùng chung handler. `wrangler.jsonc` khai báo entrypoint và origin của Pages. Với tài khoản Cloudflare và Wrangler đã được thiết lập, chạy từ gốc repository:

```bash
npx wrangler dev --config server/wrangler.jsonc
npx wrangler deploy --config server/wrangler.jsonc
```

Trước khi deploy, chọn tên Worker và danh sách origin thích hợp. Cấu hình không chứa tài khoản, token hoặc bí mật. Quy trình deploy yêu cầu quyền trên tài khoản Cloudflare và có thể yêu cầu đăng nhập trong môi trường của người quản trị; không đặt token triển khai trong `dist/` hoặc trong JavaScript của trình duyệt.

Sau khi có URL HTTPS của API, cấu hình giao diện để gọi endpoint `/api/source` tại host đó. URL HTTPS là cần thiết cho bản Pages công khai; HTTP loopback chỉ dành cho phát triển tại máy. Việc chuẩn bị mã hoặc có Worker config chưa chứng minh host đã hoạt động: phải kiểm tra một lần đọc nguồn thật từ origin của Pages sau khi triển khai.

Tài liệu Cloudflare: [cấu hình Wrangler](https://developers.cloudflare.com/workers/wrangler/configuration/), [fetch handler](https://developers.cloudflare.com/workers/runtime-apis/handlers/fetch/).

## Ranh giới tải nguồn

- Chỉ nhận URL chi tiết hiện đại có UUID của `vbpl.vn` hoặc `www.vbpl.vn`, kể cả tiền tố ngôn ngữ `/vi/` và `/en/`. Không chuyển tiếp một URL tùy ý.
- Dùng GET thông thường, `User-Agent: LegalKGLab/1.0`, không cookie hoặc thông tin xác thực của người dùng.
- Kiểm tra từng chuyển hướng trước khi tải tiếp; tối đa 3 chuyển hướng, cùng miền nguồn cho phép và cùng UUID văn bản.
- Tối đa 4 MiB HTML và 25 giây cho toàn bộ thao tác; tải theo stream để dừng khi quá giới hạn.
- Trang có script `_fec_sbu` **và toàn văn hợp lệ** vẫn có thể đọc. Trang chỉ có challenge, lỗi 403, rỗng hoặc không có đúng nội dung văn bản bị từ chối; API không giải challenge hay thử kỹ thuật né chặn.
- HTML nguồn được trả dưới dạng chuỗi JSON. Script của nguồn không được thực thi. Giao diện phải dùng decoder và xử lý văn bản an toàn, không chèn HTML nguồn vào DOM sống.
- Phản hồi không được cache mặc định; upstream có thể thay đổi hoặc từ chối truy cập. API xử lý CORS cho giao diện nhưng không bảo đảm nguồn từ xa luôn đọc được.

## Kiểm tra

```bash
node tests/validate-source-api.mjs
```

Suite dùng handler thật, decoder thật và transport fixture để kiểm tra hợp đồng, CORS, UUID, nội dung, checksum, chuyển hướng, kích thước và timeout. Fixture là văn bản giả định trong mã kiểm thử, không được đưa vào bộ dữ liệu công khai.
